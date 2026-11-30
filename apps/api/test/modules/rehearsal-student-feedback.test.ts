import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { expect, onTestFinished, test } from 'vitest'
import {
  ACTIVITY_TYPE,
  FEEDBACK_SOURCE,
  REHEARSAL_LIFECYCLE_STATE,
  SUBMISSION_JUDGMENT,
} from '@rehearsal/shared'
import { user } from '../../src/db/auth.schema'
import { recordActivityResponseInstructorReview } from '../../src/modules/activity-responses/activity-response-review.service'
import { enterRoom } from '../../src/modules/rehearsals/rehearsal-entry.service'
import {
  listRehearsalLiveInvalidations,
  parseRehearsalLiveEventCursor,
} from '../../src/modules/rehearsals/rehearsal-live-events'
import { recordRehearsalReview } from '../../src/modules/rehearsals/rehearsal-review.service'
import { listStudentRehearsals } from '../../src/modules/students/student-workspace.service'
import { resolveRehearsalStudentFeedbackVisibility } from '../../src/modules/rehearsals/rehearsal-student-feedback'
import {
  finalizeRehearsal,
  listActivityResponses,
  saveRehearsalActivityResponse,
} from '../../src/modules/rehearsals/rehearsal.service'
import { expectDomainResultValue } from '../helpers/domain-result'
import {
  seedTestRehearsal,
  seedTestRoom,
} from '../helpers/rehearsal-domain-fixtures'
import {
  buildRehearsalTestServer,
  seedAfterBootReconciliationCommit,
} from '../helpers/rehearsal-test-server'

async function createStudentFeedbackFixture(automaticFeedbackVisible: boolean) {
  const server = await buildRehearsalTestServer()
  onTestFinished(() => server.closeRehearsalTestServer())
  const { app } = server
  const now = new Date()
  const instructorId = randomUUID(),
    studentId = randomUUID(),
    roomId = randomUUID(),
    rehearsalId = randomUUID(),
    freeTextActivityId = randomUUID(),
    singleChoiceActivityId = randomUUID()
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
    name: 'Feedback Room',
    automaticFeedbackVisible,
    activities: [
      {
        id: freeTextActivityId,
        title: 'Summary',
        type: ACTIVITY_TYPE.FREE_TEXT,
        required: true,
        configuration: { prompt: 'Summarize.' },
      },
      {
        id: singleChoiceActivityId,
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
          feedback: { correct: 'Right.', incorrect: 'Not quite.' },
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
  const freeText = expectDomainResultValue(
    await saveRehearsalActivityResponse(app, rehearsalId, studentId, {
      activityId: freeTextActivityId,
      answer: { type: ACTIVITY_TYPE.FREE_TEXT, value: 'Login and reports.' },
    }),
  )
  const singleChoice = expectDomainResultValue(
    await saveRehearsalActivityResponse(app, rehearsalId, studentId, {
      activityId: singleChoiceActivityId,
      answer: { type: ACTIVITY_TYPE.SINGLE_CHOICE, optionId: 'b' },
    }),
  )
  return {
    app,
    instructorId,
    studentId,
    roomId,
    rehearsalId,
    freeText,
    singleChoice,
    singleChoiceActivityId,
  }
}

function findStudentFeedback(
  responses: { activityId: string; feedback: unknown }[],
  activityId: string,
) {
  return responses.find((response) => response.activityId === activityId)
    ?.feedback
}

test('feedback reaches the Student only once the Rehearsal is read-only', () => {
  for (const [
    roomAutomaticFeedbackVisible,
    readOnlyReason,
    automatic,
    instructor,
  ] of [
    [true, null, false, false],
    [false, null, false, false],
    [true, 'completed', true, true],
    [true, 'expired', true, true],
    [true, 'archived', true, true],
    [false, 'completed', false, true],
    [null, 'completed', false, true],
  ] as const)
    assert.deepEqual(
      resolveRehearsalStudentFeedbackVisibility({
        roomAutomaticFeedbackVisible,
        readOnlyReason,
      }),
      { automatic, instructor },
    )
})

test('a Student cannot read automatic feedback while answers are editable, even when the Room shows it', async () => {
  const fixture = await createStudentFeedbackFixture(true)
  const { app, rehearsalId, studentId, singleChoiceActivityId } = fixture
  assert.equal(fixture.singleChoice.feedback, null)
  assert.equal(
    findStudentFeedback(
      expectDomainResultValue(
        await listActivityResponses(app, rehearsalId, studentId),
      ),
      singleChoiceActivityId,
    ),
    null,
  )
  assert.equal(
    findStudentFeedback(
      expectDomainResultValue(await enterRoom(app, studentId, rehearsalId))
        .activityResponses,
      singleChoiceActivityId,
    ),
    null,
  )

  expectDomainResultValue(
    await finalizeRehearsal(app, rehearsalId, studentId, {
      confirmConversationEnd: true,
    }),
  )
  const automaticFeedback = {
    source: FEEDBACK_SOURCE.AUTO,
    judgment: SUBMISSION_JUDGMENT.INCORRECT,
    message: 'Not quite.',
  }
  expect(
    findStudentFeedback(
      expectDomainResultValue(
        await listActivityResponses(app, rehearsalId, studentId),
      ),
      singleChoiceActivityId,
    ),
  ).toMatchObject(automaticFeedback)
  expect(
    findStudentFeedback(
      expectDomainResultValue(await enterRoom(app, studentId, rehearsalId))
        .activityResponses,
      singleChoiceActivityId,
    ),
  ).toMatchObject(automaticFeedback)
})

test('a Room that hides automatic feedback hides it after finalization too', async () => {
  const { app, rehearsalId, studentId, singleChoiceActivityId } =
    await createStudentFeedbackFixture(false)
  expectDomainResultValue(
    await finalizeRehearsal(app, rehearsalId, studentId, {
      confirmConversationEnd: true,
    }),
  )
  assert.equal(
    findStudentFeedback(
      expectDomainResultValue(await enterRoom(app, studentId, rehearsalId))
        .activityResponses,
      singleChoiceActivityId,
    ),
    null,
  )
})

test('Instructor feedback invalidates the open workspace and reaches the Student once the Rehearsal is read-only', async () => {
  const { app, instructorId, studentId, roomId, rehearsalId, freeText } =
    await createStudentFeedbackFixture(false)
  const readInvalidation = async (cursor: string) =>
    expectDomainResultValue(
      await listRehearsalLiveInvalidations(
        app,
        rehearsalId,
        studentId,
        parseRehearsalLiveEventCursor(cursor),
      ),
    )
  const before = await readInvalidation('')
  assert.deepEqual(before.reasons.includes('rehearsal_feedback_changed'), false)
  const cursor = `${before.cursor.roomLifecycleVersion}:${before.cursor.rehearsalLifecycleVersion}:0`

  expectDomainResultValue(
    await recordActivityResponseInstructorReview(
      app,
      roomId,
      freeText.id,
      {
        expectedRevision: freeText.revision,
        judgment: SUBMISSION_JUDGMENT.PARTIAL,
        message: 'Add exceptions.',
      },
      instructorId,
    ),
  )
  const afterActivityReview = await readInvalidation(cursor)
  assert.deepEqual(afterActivityReview.reasons, ['rehearsal_feedback_changed'])
  assert.equal(afterActivityReview.cursor.rehearsalFeedbackVersion, 1)

  expectDomainResultValue(
    await recordRehearsalReview(
      app,
      roomId,
      rehearsalId,
      { strengths: 'Clear questions.', improvements: 'Probe exceptions.' },
      instructorId,
    ),
  )
  const afterRehearsalReview = await readInvalidation(
    `${before.cursor.roomLifecycleVersion}:${before.cursor.rehearsalLifecycleVersion}:1`,
  )
  assert.deepEqual(afterRehearsalReview.reasons, ['rehearsal_feedback_changed'])
  assert.equal(afterRehearsalReview.cursor.rehearsalFeedbackVersion, 2)

  // While the Student is still practicing, nothing reveals the feedback.
  const openEntry = expectDomainResultValue(
    await enterRoom(app, studentId, rehearsalId),
  )
  assert.equal(openEntry.review, null)
  assert.equal(
    findStudentFeedback(openEntry.activityResponses, freeText.activityId),
    null,
  )
  const [openSummary] = await listStudentRehearsals(app, studentId)
  assert.equal(openSummary?.reviewedAt, null)
  assert.equal(openSummary?.activityResponsesReviewedAt, null)

  expectDomainResultValue(
    await finalizeRehearsal(app, rehearsalId, studentId, {
      confirmConversationEnd: true,
    }),
  )
  const completedEntry = expectDomainResultValue(
    await enterRoom(app, studentId, rehearsalId),
  )
  expect(completedEntry.review).toMatchObject({
    strengths: 'Clear questions.',
    improvements: 'Probe exceptions.',
  })
  expect(
    findStudentFeedback(completedEntry.activityResponses, freeText.activityId),
  ).toMatchObject({
    source: FEEDBACK_SOURCE.INSTRUCTOR,
    judgment: SUBMISSION_JUDGMENT.PARTIAL,
    message: 'Add exceptions.',
  })
  const [completedSummary] = await listStudentRehearsals(app, studentId)
  assert.ok(completedSummary?.reviewedAt)
  assert.ok(completedSummary?.activityResponsesReviewedAt)
})

test('a two-part cursor from an older browser keeps its lifecycle versions', () => {
  assert.deepEqual(parseRehearsalLiveEventCursor('3:4'), {
    roomLifecycleVersion: 3,
    rehearsalLifecycleVersion: 4,
    rehearsalFeedbackVersion: 0,
  })
  assert.deepEqual(parseRehearsalLiveEventCursor('3:4:5'), {
    roomLifecycleVersion: 3,
    rehearsalLifecycleVersion: 4,
    rehearsalFeedbackVersion: 5,
  })
})
