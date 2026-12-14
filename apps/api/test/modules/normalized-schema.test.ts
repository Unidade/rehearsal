import { archiveRoom } from '../../src/modules/rooms/room.service'
import assert from 'node:assert/strict'
import { randomUUID, createHash } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { replyToStudent } from '../../src/modules/conversations/stakeholder-reply.service'
import * as stakeholderGateway from '../../src/modules/conversations/stakeholder-language-model.gateway'
import { Result } from 'better-result'
import { onTestFinished, test, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import {
  ACTIVITY_TYPE,
  REHEARSAL_LIFECYCLE_STATE,
  SUBMISSION_JUDGMENT,
} from '@rehearsal/shared'
import { createDatabase } from '../../src/db/database'
import { user } from '../../src/db/auth.schema'
import {
  activityResponses,
  activityResponseAssessments,
  rooms,
  roomActivities,
  messages,
  mediaObjects,
  rehearsals,
} from '../../src/db/domain.schema'
import { savePersistedRehearsalActivityResponse } from '../../src/modules/rehearsals/rehearsal.service'
import { finalizePersistedRehearsal } from '../../src/modules/rehearsals/rehearsal.repository'
import { recordActivityResponseInstructorReview } from '../../src/modules/activity-responses/activity-response-review.service'
import { enterRoom } from '../../src/modules/rehearsals/rehearsal-entry.service'
import { presentRehearsalEntry } from '../../src/modules/rehearsals/rehearsal-entry.presenter'
import { appendRehearsalMessage } from '../../src/modules/conversations/message.repository'
import { expectDomainResultValue } from '../helpers/domain-result'
import {
  buildRehearsalTestServer,
  seedAfterBootReconciliationCommit,
} from '../helpers/rehearsal-test-server'
import {
  seedTestRoom,
  seedTestRehearsal,
} from '../helpers/rehearsal-domain-fixtures'

async function normalizedFixture() {
  const directory = await mkdtemp(join(tmpdir(), 'rehearsal-schema-'))
  const databasePath = join(directory, 'rehearsal.sqlite')
  const server = await buildRehearsalTestServer({ databasePath })
  const second = await createDatabase(databasePath)
  onTestFinished(async () => {
    second.client.close()
    await server.closeRehearsalTestServer()
    await rm(directory, { recursive: true, force: true })
  })
  const { app } = server
  const instructorId = randomUUID(),
    studentId = randomUUID(),
    roomId = randomUUID(),
    rehearsalId = randomUUID()
  const freeId = randomUUID(),
    choiceId = randomUUID()
  const now = new Date()
  await seedAfterBootReconciliationCommit(() =>
    app.db
      .insert(user)
      .values([
        {
          id: instructorId,
          name: 'Instructor',
          email: `${instructorId}@example.com`,
          role: 'instructor',
          createdAt: now,
          updatedAt: now,
        },
        {
          id: studentId,
          name: 'Student',
          email: `${studentId}@example.com`,
          role: 'student',
          createdAt: now,
          updatedAt: now,
        },
      ])
      .run(),
  )
  await seedTestRoom(app.db, {
    id: roomId,
    instructorId,
    name: 'Normalized Room',
    activities: [
      {
        id: freeId,
        title: 'Summary',
        type: ACTIVITY_TYPE.FREE_TEXT,
        required: true,
        configuration: { prompt: 'Summarize.' },
      },
      {
        id: choiceId,
        title: 'Priority',
        type: ACTIVITY_TYPE.SINGLE_CHOICE,
        required: false,
        configuration: {
          prompt: 'Choose.',
          options: [
            { id: 'a', label: 'A' },
            { id: 'b', label: 'B' },
          ],
          correctOptionId: 'a',
          feedback: { correct: 'Yes.', incorrect: 'No.' },
        },
      },
    ],
  })
  await seedTestRehearsal(app.db, {
    id: rehearsalId,
    roomId,
    studentId,
    lifecycleState: REHEARSAL_LIFECYCLE_STATE.CONVERSING,
  })
  return {
    app,
    second,
    instructorId,
    studentId,
    roomId,
    rehearsalId,
    freeId,
    choiceId,
  }
}

test('responses use revision-bound assessments and reject stale edits without losing feedback', async () => {
  const {
    app,
    instructorId,
    studentId,
    roomId,
    rehearsalId,
    freeId,
    choiceId,
  } = await normalizedFixture()
  const save = (
    activityId: string,
    value: string,
    expectedRevision: number | null,
  ) =>
    savePersistedRehearsalActivityResponse(app.db, rehearsalId, studentId, {
      activityId,
      answer: { type: ACTIVITY_TYPE.FREE_TEXT, value },
      expectedRevision,
    })
  const first = expectDomainResultValue(await save(freeId, 'First', null))
  const reviewed = expectDomainResultValue(
    await recordActivityResponseInstructorReview(
      app,
      roomId,
      first.id,
      {
        expectedRevision: first.revision,
        judgment: SUBMISSION_JUDGMENT.PARTIAL,
        message: 'Add exceptions.',
      },
      instructorId,
    ),
  )
  assert.equal(reviewed.feedback?.reviewerId, instructorId)
  assert.ok(reviewed.feedback?.assessedAt)
  assert.equal((await save(freeId, 'Stale', null)).isErr(), true)
  assert.equal(
    (await app.db.select().from(activityResponseAssessments).get())?.message,
    'Add exceptions.',
  )
  const revised = expectDomainResultValue(
    await save(freeId, 'Revised', first.revision),
  )
  assert.equal(revised.revision, 2)
  assert.equal(revised.feedback, null)
  assert.equal(
    (
      await recordActivityResponseInstructorReview(
        app,
        roomId,
        first.id,
        {
          expectedRevision: 1,
          judgment: SUBMISSION_JUDGMENT.CORRECT,
        },
        instructorId,
      )
    ).isErr(),
    true,
  )
  const choice = expectDomainResultValue(
    await savePersistedRehearsalActivityResponse(
      app.db,
      rehearsalId,
      studentId,
      {
        activityId: choiceId,
        answer: { type: ACTIVITY_TYPE.SINGLE_CHOICE, optionId: 'a' },
        expectedRevision: null,
      },
    ),
  )
  assert.equal(
    (
      await app.db
        .select()
        .from(activityResponseAssessments)
        .where(eq(activityResponseAssessments.activityResponseId, choice.id))
        .get()
    )?.judgment,
    SUBMISSION_JUDGMENT.CORRECT,
  )
  await assert.rejects(
    app.db
      .update(activityResponses)
      .set({ revision: choice.revision + 1, selectedOptionId: 'b' })
      .where(eq(activityResponses.id, choice.id))
      .run(),
    (error: Error) =>
      error instanceof Error &&
      error.cause instanceof Error &&
      error.cause.message.includes('FOREIGN KEY'),
  )
  const stored = await app.db
    .select()
    .from(activityResponses)
    .where(eq(activityResponses.id, choice.id))
    .get()
  assert.equal(stored?.revision, 1)
  const entry = presentRehearsalEntry(
    expectDomainResultValue(await enterRoom(app, studentId, rehearsalId)),
  )
  assert.equal(
    JSON.stringify(entry.workspace.activities).includes('correctOptionId'),
    false,
  )
  assert.equal(
    JSON.stringify(entry.workspace.activities).includes('feedback'),
    false,
  )
  // The prompt lists what the Student must discover; it stays on the server.
  assert.equal(JSON.stringify(entry).includes('systemPrompt'), false)
  assert.equal(JSON.stringify(entry).includes('Stay in character.'), false)
})

test('separate SQLite writers serialize response saving and finalization and freeze the committed evidence', async () => {
  const { app, second, studentId, roomId, rehearsalId, freeId } =
    await normalizedFixture()
  const first = expectDomainResultValue(
    await savePersistedRehearsalActivityResponse(
      app.db,
      rehearsalId,
      studentId,
      {
        activityId: freeId,
        answer: { type: ACTIVITY_TYPE.FREE_TEXT, value: 'Initial' },
        expectedRevision: null,
      },
    ),
  )
  const [save, finalize] = await Promise.all([
    savePersistedRehearsalActivityResponse(second.db, rehearsalId, studentId, {
      activityId: freeId,
      answer: { type: ACTIVITY_TYPE.FREE_TEXT, value: 'Concurrent' },
      expectedRevision: first.revision,
    }),
    finalizePersistedRehearsal(app.db, rehearsalId, studentId, {
      confirmConversationEnd: true,
    }),
  ])
  assert.equal(finalize.isOk(), true)
  const frozen = await second.db
    .select()
    .from(activityResponses)
    .where(eq(activityResponses.id, first.id))
    .get()
  assert.equal(frozen?.textValue, save.isOk() ? 'Concurrent' : 'Initial')
  assert.equal(
    (
      await savePersistedRehearsalActivityResponse(
        second.db,
        rehearsalId,
        studentId,
        {
          activityId: freeId,
          answer: { type: ACTIVITY_TYPE.FREE_TEXT, value: 'Too late' },
          expectedRevision: frozen?.revision,
        },
      )
    ).isErr(),
    true,
  )
  await assert.rejects(
    second.db
      .update(activityResponses)
      .set({ textValue: 'Bypass', revision: (frozen?.revision ?? 0) + 1 })
      .where(eq(activityResponses.id, first.id))
      .run(),
  )
  await assert.rejects(
    second.db
      .delete(activityResponses)
      .where(eq(activityResponses.id, first.id))
      .run(),
  )
  await assert.rejects(
    second.db
      .update(roomActivities)
      .set({ title: 'Rewrite' })
      .where(eq(roomActivities.id, freeId))
      .run(),
  )
  expectDomainResultValue(await archiveRoom(app, roomId))
  await app.db.delete(rooms).where(eq(rooms.id, roomId)).run()
  assert.equal((await second.db.select().from(rehearsals).all()).length, 0)
  assert.equal(
    (await second.db.select().from(activityResponses).all()).length,
    0,
  )
  assert.equal(
    (await second.client.execute('PRAGMA foreign_key_check')).rows.length,
    0,
  )
})

test('transcript identity retries preserve one record and digest media never serves changed bytes', async () => {
  const { app, rehearsalId } = await normalizedFixture()
  const clientMessageId = randomUUID()
  const input = {
    rehearsalId,
    role: 'student' as const,
    content: 'Question',
    clientMessageId,
  }
  const first = expectDomainResultValue(
    await appendRehearsalMessage(app, input),
  )
  assert.equal(
    expectDomainResultValue(await appendRehearsalMessage(app, input)).id,
    first.id,
  )
  assert.equal(
    (
      await appendRehearsalMessage(app, { ...input, content: 'Changed' })
    ).isErr(),
    true,
  )
  await assert.rejects(
    app.db.delete(messages).where(eq(messages.id, first.id)).run(),
  )
  const media = await app.db.select().from(mediaObjects).get()
  assert.ok(media)
  const url = `/assets/rehearsal/media/${media.contentHash}`
  const response = await app.inject({ method: 'GET', url })
  assert.equal(response.statusCode, 200)
  assert.equal(
    createHash('sha256').update(response.rawPayload).digest('hex'),
    media.contentHash,
  )
  await assert.rejects(
    app.db
      .update(mediaObjects)
      .set({ byteSize: 1 })
      .where(eq(mediaObjects.id, media.id))
      .run(),
  )
  await writeFile(join(app.rehearsalMediaRoot, media.storageKey), 'changed')
  assert.equal((await app.inject({ method: 'GET', url })).statusCode, 503)
})

test('retrying an unanswered question after another turn retrieves only its own reply', async () => {
  const { app, rehearsalId, studentId } = await normalizedFixture()
  const clientMessageId = randomUUID()
  const first = expectDomainResultValue(
    await appendRehearsalMessage(app, {
      rehearsalId,
      role: 'student',
      content: 'Primeira',
      clientMessageId,
    }),
  )
  const second = expectDomainResultValue(
    await replyToStudent(app, rehearsalId, studentId, 'Segunda', randomUUID()),
  )
  const retry = () =>
    replyToStudent(app, rehearsalId, studentId, 'Primeira', clientMessageId)
  const answer = expectDomainResultValue(await retry())
  assert.notEqual(answer.id, second.id)
  assert.match(answer.content, /Primeira/)
  assert.equal(expectDomainResultValue(await retry()).id, answer.id)
  const rows = await app.db
    .select()
    .from(messages)
    .where(eq(messages.replyToMessageId, first.id))
    .all()
  assert.deepEqual(
    rows.map((row) => row.id),
    [answer.id],
  )
})

test('archiving a Room during generation prevents a late answer from entering Evidence', async () => {
  const { app, roomId, rehearsalId, studentId } = await normalizedFixture()
  const generation = vi
    .spyOn(stakeholderGateway, 'generateReply')
    .mockImplementationOnce(async () => {
      expectDomainResultValue(await archiveRoom(app, roomId))
      return Result.ok('Late reply')
    })
  onTestFinished(() => {
    generation.mockRestore()
  })
  const result = await replyToStudent(
    app,
    rehearsalId,
    studentId,
    'Pergunta',
    randomUUID(),
  )
  assert.equal(generation.mock.calls.length, 1)
  assert.ok(result.isErr())
  assert.equal(
    (
      await app.db
        .select()
        .from(messages)
        .where(eq(messages.content, 'Late reply'))
        .all()
    ).length,
    0,
  )
})
