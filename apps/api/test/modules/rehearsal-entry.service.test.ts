import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { onTestFinished, test } from 'vitest'
import {
  ACTIVITY_TYPE,
  REHEARSAL_INITIAL_INTERACTION_MODE,
  REHEARSAL_LIFECYCLE_STATE,
  ROOM_LIFECYCLE_STATE,
} from '@rehearsal/shared'
import { user } from '../../src/db/auth.schema'
import { rehearsals, rooms } from '../../src/db/domain.schema'
import {
  StakeholderModelNotConfiguredError,
  RehearsalMessageIdentityConflictError,
} from '../../src/modules/conversations/stakeholder-conversation-error'
import { replyToStudent } from '../../src/modules/conversations/stakeholder-reply.service'
import { RehearsalEntryRoomUnavailableError } from '../../src/modules/rehearsals/rehearsal-error'
import { enterRoom } from '../../src/modules/rehearsals/rehearsal-entry.service'
import { RehearsalInteractionUnavailableError } from '../../src/modules/rehearsals/rehearsal-lifecycle'
import {
  listActivityResponses,
  startRehearsalConversation,
  saveRehearsalActivityResponse,
  finalizeRehearsal,
} from '../../src/modules/rehearsals/rehearsal.service'
import {
  expectDomainResultError,
  expectDomainResultValue,
} from '../helpers/domain-result'
import {
  buildRehearsalTestServer,
  seedAfterBootReconciliationCommit,
} from '../helpers/rehearsal-test-server'
import { seedTestRoom } from '../helpers/rehearsal-domain-fixtures'

async function createEntryFixture() {
  const server = await buildRehearsalTestServer()
  onTestFinished(() => server.closeRehearsalTestServer())
  const app = server.app
  const now = new Date()
  const instructorId = randomUUID(),
    firstStudentId = randomUUID(),
    secondStudentId = randomUUID()
  await seedAfterBootReconciliationCommit(async () => {
    for (const [id, role] of [
      [instructorId, 'instructor'],
      [firstStudentId, 'student'],
      [secondStudentId, 'student'],
    ] as const) {
      await app.db
        .insert(user)
        .values({
          id,
          name: role,
          email: `${id}@example.com`,
          role,
          createdAt: now,
          updatedAt: now,
        })
        .run()
    }
  })
  const roomId = randomUUID(),
    activityId = randomUUID()
  await seedTestRoom(app.db, {
    id: roomId,
    instructorId,
    name: 'Interview',
    invitationCode: 'invite-code',
    conversationDurationSeconds: 1_800,
    activities: [
      {
        id: activityId,
        title: 'Private answer',
        type: ACTIVITY_TYPE.FREE_TEXT,
        required: true,
        configuration: { prompt: 'Answer' },
      },
    ],
  })
  return { app, roomId, activityId, firstStudentId, secondStudentId }
}

test('entry isolates Evidence and typed messages preserve opening, idempotency and outage recovery', async () => {
  const { app, activityId, firstStudentId, secondStudentId } =
    await createEntryFixture()
  const first = expectDomainResultValue(
    await enterRoom(app, firstStudentId, 'invite-code'),
  )
  const second = expectDomainResultValue(
    await enterRoom(app, secondStudentId, 'invite-code'),
  )
  assert.equal(first.rehearsal.lifecycleState, REHEARSAL_LIFECYCLE_STATE.READY)
  assert.equal(first.rehearsal.startedAt, null)
  assert.equal(first.onboarding.clock.remainingConversationSeconds, 1_800)
  expectDomainResultValue(
    await startRehearsalConversation(app, first.rehearsal.id, firstStudentId, {
      initialInteractionMode: REHEARSAL_INITIAL_INTERACTION_MODE.TEXT,
      expectedLifecycleVersion: null,
    }),
  )
  const clientId = randomUUID()
  const reply = expectDomainResultValue(
    await replyToStudent(
      app,
      first.rehearsal.id,
      firstStudentId,
      'Private evidence',
      clientId,
    ),
  )
  assert.equal(
    expectDomainResultValue(
      await replyToStudent(
        app,
        first.rehearsal.id,
        firstStudentId,
        'Private evidence',
        clientId,
      ),
    ).id,
    reply.id,
  )
  expectDomainResultError(
    await replyToStudent(
      app,
      first.rehearsal.id,
      firstStudentId,
      'Different content',
      clientId,
    ),
    RehearsalMessageIdentityConflictError,
  )
  const resumed = expectDomainResultValue(
    await enterRoom(app, firstStudentId, first.rehearsal.id),
  )
  assert.deepEqual(
    resumed.messages.map((message) => message.content),
    ['Hello.', 'Private evidence', 'Resposta simulada para: Private evidence'],
  )
  assert.equal(resumed.messages[0]?.purpose, 'opening')
  assert.equal(
    expectDomainResultValue(
      await enterRoom(app, secondStudentId, second.rehearsal.id),
    ).messages.length,
    0,
  )
  expectDomainResultValue(
    await saveRehearsalActivityResponse(
      app,
      first.rehearsal.id,
      firstStudentId,
      {
        activityId,
        answer: { type: ACTIVITY_TYPE.FREE_TEXT, value: 'First only' },
      },
    ),
  )
  assert.equal(
    expectDomainResultValue(
      await listActivityResponses(app, first.rehearsal.id, firstStudentId),
    ).length,
    1,
  )
  assert.equal(
    expectDomainResultValue(
      await listActivityResponses(app, second.rehearsal.id, secondStudentId),
    ).length,
    0,
  )
  for (const result of await Promise.all(
    ['A', 'B'].map((text) =>
      replyToStudent(
        app,
        first.rehearsal.id,
        firstStudentId,
        text,
        randomUUID(),
      ),
    ),
  ))
    expectDomainResultValue(result)
  const transcript = expectDomainResultValue(
    await enterRoom(app, firstStudentId, first.rehearsal.id),
  ).messages
  assert.deepEqual(
    transcript.map((message) => message.sequence),
    transcript.map((_, index) => index + 1),
  )
  app.config.AI_DEBUG = false
  const outageId = randomUUID()
  expectDomainResultError(
    await replyToStudent(
      app,
      first.rehearsal.id,
      firstStudentId,
      'Question before outage',
      outageId,
    ),
    StakeholderModelNotConfiguredError,
  )
  app.config.AI_DEBUG = true
  const recovered = expectDomainResultValue(
    await replyToStudent(
      app,
      first.rehearsal.id,
      firstStudentId,
      'Question before outage',
      outageId,
    ),
  )
  assert.equal(
    expectDomainResultValue(
      await replyToStudent(
        app,
        first.rehearsal.id,
        firstStudentId,
        'Question before outage',
        outageId,
      ),
    ).id,
    recovered.id,
  )
})

test('finalization and Room archival preserve Evidence and refuse new work', async () => {
  const { app, roomId, activityId, firstStudentId, secondStudentId } =
    await createEntryFixture()
  const first = expectDomainResultValue(
    await enterRoom(app, firstStudentId, 'invite-code'),
  )
  expectDomainResultValue(
    await startRehearsalConversation(app, first.rehearsal.id, firstStudentId, {
      initialInteractionMode: REHEARSAL_INITIAL_INTERACTION_MODE.TEXT,
      expectedLifecycleVersion: null,
    }),
  )
  expectDomainResultValue(
    await saveRehearsalActivityResponse(
      app,
      first.rehearsal.id,
      firstStudentId,
      {
        activityId,
        answer: { type: ACTIVITY_TYPE.FREE_TEXT, value: 'Evidence' },
      },
    ),
  )
  expectDomainResultValue(
    await finalizeRehearsal(app, first.rehearsal.id, firstStudentId, {
      confirmConversationEnd: true,
    }),
  )
  assert.equal(
    expectDomainResultValue(
      await enterRoom(app, firstStudentId, first.rehearsal.id),
    ).readOnlyReason,
    REHEARSAL_LIFECYCLE_STATE.COMPLETED,
  )
  await app.db
    .update(rooms)
    .set({
      lifecycleState: ROOM_LIFECYCLE_STATE.ARCHIVED,
      archivedAt: new Date(),
    })
    .where(eq(rooms.id, roomId))
    .run()
  expectDomainResultError(
    await replyToStudent(
      app,
      first.rehearsal.id,
      firstStudentId,
      'Blocked',
      randomUUID(),
    ),
    RehearsalInteractionUnavailableError,
  )
  expectDomainResultError(
    await enterRoom(app, secondStudentId, 'invite-code'),
    RehearsalEntryRoomUnavailableError,
  )
  await assert.rejects(() =>
    app.db
      .update(rooms)
      .set({ lifecycleState: ROOM_LIFECYCLE_STATE.DRAFT, archivedAt: null })
      .where(eq(rooms.id, roomId))
      .run(),
  )
})

test('the schema rejects a persisted Conversing Rehearsal with no Start instant', async () => {
  const { app, firstStudentId } = await createEntryFixture()
  const first = expectDomainResultValue(
    await enterRoom(app, firstStudentId, 'invite-code'),
  )
  await assert.rejects(() =>
    app.db
      .update(rehearsals)
      .set({
        lifecycleState: REHEARSAL_LIFECYCLE_STATE.CONVERSING,
        startedAt: null,
      })
      .where(eq(rehearsals.id, first.rehearsal.id))
      .run(),
  )
  assert.equal(
    expectDomainResultValue(
      await enterRoom(app, firstStudentId, first.rehearsal.id),
    ).rehearsal.lifecycleState,
    REHEARSAL_LIFECYCLE_STATE.READY,
  )
})
