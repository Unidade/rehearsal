import { hashPassword } from 'better-auth/crypto'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { onTestFinished, test } from 'vitest'
import {
  ACTIVITY_TYPE,
  REHEARSAL_LIFECYCLE_STATE,
  SUBMISSION_JUDGMENT,
} from '@rehearsal/shared'
import {
  REHEARSAL_LIFECYCLE_HTTP_ERROR_CODE,
  RehearsalFinalizationCommandSchema,
  type RehearsalFinalizationAnswer,
} from '@rehearsal/shared/contracts/rehearsal'
import { account, user } from '../../src/db/auth.schema'
import {
  activityResponseAssessments,
  activityResponses,
  rehearsals,
} from '../../src/db/domain.schema'
import { ActivityAnswerInvalidError } from '../../src/modules/activities/activity-registry'
import {
  RehearsalActivityNotFoundInRoomError,
  RehearsalFinalizationActivityResponseDuplicatedError,
} from '../../src/modules/rehearsals/rehearsal-error'
import {
  RehearsalActiveConversationFinalizationConfirmationRequiredError,
  RehearsalRequiredActivityResponsesMissingError,
} from '../../src/modules/rehearsals/rehearsal-lifecycle'
import {
  finalizeRehearsal,
  listActivityResponses,
} from '../../src/modules/rehearsals/rehearsal.service'
import {
  expectDomainResultError,
  expectDomainResultValue,
} from '../helpers/domain-result'
import {
  seedTestRehearsal,
  seedTestRoom,
} from '../helpers/rehearsal-domain-fixtures'
import {
  buildRehearsalTestServer,
  seedAfterBootReconciliationCommit,
} from '../helpers/rehearsal-test-server'

async function createFinalizationAnswersFixture() {
  const server = await buildRehearsalTestServer()
  onTestFinished(() => server.closeRehearsalTestServer())
  const { app } = server
  const now = new Date()
  const instructorId = randomUUID(),
    studentId = randomUUID(),
    roomId = randomUUID(),
    rehearsalId = randomUUID(),
    summaryActivityId = randomUUID(),
    priorityActivityId = randomUUID(),
    notesActivityId = randomUUID()
  await seedAfterBootReconciliationCommit(() =>
    app.db
      .insert(user)
      .values(
        (
          [
            [instructorId, 'instructor'],
            [studentId, 'student'],
          ] as const
        ).map(([id, role]) => ({
          id,
          name: role,
          email: `${id}@example.com`,
          role,
          createdAt: now,
          updatedAt: now,
        })),
      )
      .run(),
  )
  await seedTestRoom(app.db, {
    id: roomId,
    instructorId,
    name: 'Finalization Room',
    activities: [
      {
        id: summaryActivityId,
        title: 'Summary',
        type: ACTIVITY_TYPE.FREE_TEXT,
        required: true,
        configuration: { prompt: 'Summarize.' },
      },
      {
        id: priorityActivityId,
        title: 'Priority',
        type: ACTIVITY_TYPE.SINGLE_CHOICE,
        required: true,
        configuration: {
          prompt: 'Choose.',
          options: [
            { id: 'a', label: 'A' },
            { id: 'b', label: 'B' },
          ],
          correctOptionId: 'a',
        },
      },
      {
        id: notesActivityId,
        title: 'Notes',
        type: ACTIVITY_TYPE.FREE_TEXT,
        required: false,
        configuration: { prompt: 'Anything else?' },
      },
    ],
  })
  await seedTestRehearsal(app.db, {
    id: rehearsalId,
    roomId,
    studentId,
    lifecycleState: REHEARSAL_LIFECYCLE_STATE.CONVERSING,
  })
  const summaryAnswer = (value: string): RehearsalFinalizationAnswer => ({
    activityId: summaryActivityId,
    answer: { type: ACTIVITY_TYPE.FREE_TEXT, value },
  })
  const priorityAnswer = (optionId: string): RehearsalFinalizationAnswer => ({
    activityId: priorityActivityId,
    answer: { type: ACTIVITY_TYPE.SINGLE_CHOICE, optionId },
  })
  const readStoredActivityResponses = () =>
    app.db
      .select()
      .from(activityResponses)
      .where(eq(activityResponses.rehearsalId, rehearsalId))
      .all()
  const readStoredRehearsalLifecycleState = async () =>
    (
      await app.db
        .select()
        .from(rehearsals)
        .where(eq(rehearsals.id, rehearsalId))
        .get()
    )?.lifecycleState
  return {
    app,
    studentId,
    rehearsalId,
    summaryActivityId,
    priorityActivityId,
    summaryAnswer,
    priorityAnswer,
    readStoredActivityResponses,
    readStoredRehearsalLifecycleState,
  }
}

test('Finalize stores the submitted answers and completes the Rehearsal together', async () => {
  const fixture = await createFinalizationAnswersFixture()
  // The optional Activity may stay unanswered.
  const finalized = expectDomainResultValue(
    await finalizeRehearsal(fixture.app, fixture.rehearsalId, fixture.studentId, {
      confirmConversationEnd: true,
      answers: [fixture.summaryAnswer('Login and reports.'), fixture.priorityAnswer('a')],
    }),
  )
  assert.equal(finalized.lifecycleState, REHEARSAL_LIFECYCLE_STATE.COMPLETED)
  const stored = await fixture.readStoredActivityResponses()
  assert.deepEqual(
    Object.fromEntries(
      stored.map((response) => [response.activityId, response.revision]),
    ),
    { [fixture.summaryActivityId]: 1, [fixture.priorityActivityId]: 1 },
  )
  const priority = stored.find(
    (response) => response.activityId === fixture.priorityActivityId,
  )
  assert.equal(
    (
      await fixture.app.db
        .select()
        .from(activityResponseAssessments)
        .where(eq(activityResponseAssessments.activityResponseId, priority!.id))
        .get()
    )?.judgment,
    SUBMISSION_JUDGMENT.CORRECT,
  )
  // The submitted answers are the Evidence the Student reads back.
  assert.equal(
    expectDomainResultValue(
      await listActivityResponses(fixture.app, fixture.rehearsalId, fixture.studentId),
    ).length,
    2,
  )
})

test('a refused Finalize stores no answer and leaves the Rehearsal open', async () => {
  const fixture = await createFinalizationAnswersFixture()
  const finalize = (
    answers: RehearsalFinalizationAnswer[],
    confirmConversationEnd = true,
  ) =>
    finalizeRehearsal(fixture.app, fixture.rehearsalId, fixture.studentId, {
      confirmConversationEnd,
      answers,
    })

  // Each refusal carries valid answers ahead of the one it rejects.
  expectDomainResultError(
    await finalize([fixture.summaryAnswer('Valid'), fixture.priorityAnswer('z')]),
    ActivityAnswerInvalidError,
  )
  expectDomainResultError(
    await finalize([
      fixture.summaryAnswer('Valid'),
      fixture.priorityAnswer('a'),
      {
        activityId: randomUUID(),
        answer: { type: ACTIVITY_TYPE.FREE_TEXT, value: 'Elsewhere' },
      },
    ]),
    RehearsalActivityNotFoundInRoomError,
  )
  assert.deepEqual(
    expectDomainResultError(
      await finalize([fixture.summaryAnswer('Valid')]),
      RehearsalRequiredActivityResponsesMissingError,
    ).missingActivityIds,
    [fixture.priorityActivityId],
  )
  expectDomainResultError(
    await finalize(
      [fixture.summaryAnswer('Valid'), fixture.priorityAnswer('a')],
      false,
    ),
    RehearsalActiveConversationFinalizationConfirmationRequiredError,
  )
  assert.deepEqual(
    expectDomainResultError(
      await finalize([
        fixture.summaryAnswer('First'),
        fixture.priorityAnswer('a'),
        fixture.summaryAnswer('Second'),
      ]),
      RehearsalFinalizationActivityResponseDuplicatedError,
    ).activityIds,
    [fixture.summaryActivityId],
  )

  assert.deepEqual(await fixture.readStoredActivityResponses(), [])
  assert.equal(
    await fixture.readStoredRehearsalLifecycleState(),
    REHEARSAL_LIFECYCLE_STATE.CONVERSING,
  )

  // Nothing was left behind, so a corrected batch now completes.
  expectDomainResultValue(
    await finalize([fixture.summaryAnswer('Valid'), fixture.priorityAnswer('b')]),
  )
  assert.equal((await fixture.readStoredActivityResponses()).length, 2)
})

test('a repeated Finalize replays the completion without storing its answers again', async () => {
  const fixture = await createFinalizationAnswersFixture()
  const answers = [fixture.summaryAnswer('Final'), fixture.priorityAnswer('a')]
  const first = expectDomainResultValue(
    await finalizeRehearsal(fixture.app, fixture.rehearsalId, fixture.studentId, {
      confirmConversationEnd: true,
      answers,
    }),
  )
  const stored = await fixture.readStoredActivityResponses()
  for (const replayedAnswers of [
    answers,
    [fixture.summaryAnswer('Changed'), fixture.priorityAnswer('b')],
  ]) {
    const replay = expectDomainResultValue(
      await finalizeRehearsal(fixture.app, fixture.rehearsalId, fixture.studentId, {
        confirmConversationEnd: true,
        answers: replayedAnswers,
      }),
    )
    assert.deepEqual(replay, first)
  }
  assert.deepEqual(await fixture.readStoredActivityResponses(), stored)
})

test('answers reach the server only through a Finalize that lists them', async () => {
  const { app, summaryActivityId } = await createFinalizationAnswersFixture()
  const activityResponsesUrl = '/api/rehearsals/:rehearsalId/activity-responses'
  assert.equal(app.hasRoute({ method: 'GET', url: activityResponsesUrl }), true)
  assert.equal(app.hasRoute({ method: 'POST', url: activityResponsesUrl }), false)
  assert.equal(RehearsalFinalizationCommandSchema.safeParse({}).success, false)
  assert.equal(
    RehearsalFinalizationCommandSchema.safeParse({
      answers: [
        {
          activityId: summaryActivityId,
          answer: { type: ACTIVITY_TYPE.FREE_TEXT, value: 'Answer' },
          expectedRevision: null,
        },
      ],
    }).success,
    false,
  )
})

test('the Student submits one complete batch over HTTP after local editing', async () => {
  const fixture = await createFinalizationAnswersFixture()
  const { app, rehearsalId, studentId } = fixture
  const password = randomUUID()
  const now = new Date()
  await app.db.insert(account).values({
    id: randomUUID(),
    accountId: studentId,
    providerId: 'credential',
    userId: studentId,
    password: await hashPassword(password),
    createdAt: now,
    updatedAt: now,
  }).run()
  const signIn = await app.inject({
    method: 'POST',
    url: '/api/auth/sign-in/email',
    payload: { email: `${studentId}@example.com`, password },
  })
  assert.equal(signIn.statusCode, 200)
  const cookie = signIn.cookies.map(({ name, value }) => `${name}=${value}`).join('; ')
  const submit = (payload: { confirmConversationEnd: boolean; answers?: RehearsalFinalizationAnswer[] }) =>
    app.inject({
      method: 'POST',
      url: `/api/rehearsals/${rehearsalId}/finalization`,
      headers: { cookie, origin: 'http://localhost:5173' },
      payload,
    })
  const summary = fixture.summaryAnswer('Discovery')
  const priority = fixture.priorityAnswer('a')
  const answers = [summary, priority]
  assert.equal((await submit({ confirmConversationEnd: true })).statusCode, 400)
  assert.equal((await submit({ answers, confirmConversationEnd: false })).statusCode, 422)
  assert.equal((await submit({ answers: [summary], confirmConversationEnd: true })).statusCode, 422)
  const duplicate = await submit({ answers: [...answers, priority], confirmConversationEnd: true })
  assert.equal(duplicate.statusCode, 422)
  assert.equal(duplicate.json().code, REHEARSAL_LIFECYCLE_HTTP_ERROR_CODE.DUPLICATE_ACTIVITY_ANSWERS)
  assert.deepEqual(await fixture.readStoredActivityResponses(), [])
  assert.equal((await submit({ answers, confirmConversationEnd: true })).statusCode, 200)
  assert.equal((await fixture.readStoredActivityResponses()).length, 2)
})
