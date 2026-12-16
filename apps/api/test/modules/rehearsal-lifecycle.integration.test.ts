import {
  seedTestRoom,
  seedTestRehearsal,
} from '../helpers/rehearsal-domain-fixtures'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { onTestFinished, test } from 'vitest'
import { asc, eq } from 'drizzle-orm'
import {
  ACTIVITY_TYPE,
  ANSWER_TYPE,
  REHEARSAL_INITIAL_INTERACTION_MODE,
  REHEARSAL_LIFECYCLE_JOURNAL_EVENT_TYPE,
  REHEARSAL_LIFECYCLE_STATE,
  ROOM_LIFECYCLE_STATE,
} from '@rehearsal/shared'
import { user } from '../../src/db/auth.schema'
import {
  activityResponses,
  rehearsalLifecycleJournalEvents,
  rehearsals,
} from '../../src/db/domain.schema'
import { enterRoom } from '../../src/modules/rehearsals/rehearsal-entry.service'
import { replyToStudent } from '../../src/modules/conversations/stakeholder-reply.service'
import {
  finalizeRehearsal,
  getRehearsalClock,
  listActivityResponses,
  startRehearsalConversation,
} from '../../src/modules/rehearsals/rehearsal.service'
import {
  RehearsalCannotBeFinalizedFromCurrentStateError,
  RehearsalCannotBeStartedFromCurrentStateError,
  RehearsalCapabilityUnavailableInCurrentStateError,
  RehearsalInteractionUnavailableError,
} from '../../src/modules/rehearsals/rehearsal-lifecycle'
import { reconcileOverdueRehearsalLifecycleRecords } from '../../src/modules/rehearsals/rehearsal-lifecycle.repository'
import {
  expectDomainResultError,
  expectDomainResultValue,
} from '../helpers/domain-result'
import {
  buildRehearsalTestServer,
  seedAfterBootReconciliationCommit,
} from '../helpers/rehearsal-test-server'

async function createLifecycleTestApp() {
  const server = await buildRehearsalTestServer()
  onTestFinished(() => server.closeRehearsalTestServer())
  return server.app
}

type LifecycleTestApp = Awaited<ReturnType<typeof createLifecycleTestApp>>

/**
 * One Student's Rehearsal whose Room due date has already elapsed while the
 * stored row still says it is running. Nothing has synchronized it: every case
 * below starts from its own copy, so a command that skipped synchronization
 * could not borrow the transition from an earlier command or the reconciler.
 */
async function seedOverdueRehearsal(
  app: LifecycleTestApp,
  storedState:
    | typeof REHEARSAL_LIFECYCLE_STATE.READY
    | typeof REHEARSAL_LIFECYCLE_STATE.CONVERSING,
) {
  const now = new Date(),
    instructorId = randomUUID(),
    studentId = randomUUID(),
    roomId = randomUUID(),
    activityId = randomUUID()
  const readyAt = new Date(now.getTime() - 600_000)
  await seedAfterBootReconciliationCommit(async () => {
    for (const [id, role] of [
      [instructorId, 'instructor'],
      [studentId, 'student'],
    ] as const)
      await app.db
        .insert(user)
        .values({
          id,
          name: role,
          email: id + '@example.com',
          role,
          createdAt: readyAt,
          updatedAt: readyAt,
        })
        .run()
  })
  await seedTestRoom(app.db, {
    id: roomId,
    instructorId,
    name: 'Elicitation',
    invitationCode: randomUUID(),
    dueAt: new Date(now.getTime() - 60_000),
    publishedAt: new Date(now.getTime() - 900_000),
    activities: [
      {
        id: activityId,
        title: 'Requirements list',
        type: ACTIVITY_TYPE.FREE_TEXT,
        required: true,
        configuration: { prompt: 'List the requirements' },
      },
    ],
  })
  const rehearsalId = randomUUID()
  await seedTestRehearsal(app.db, {
    id: rehearsalId,
    roomId,
    studentId,
    readyAt,
    createdAt: readyAt,
    lifecycleState: storedState,
    startedAt:
      storedState === REHEARSAL_LIFECYCLE_STATE.CONVERSING ? readyAt : null,
  })
  return { studentId, rehearsalId, activityId }
}

async function readRehearsalLifecycleEvidence(
  app: LifecycleTestApp,
  rehearsalId: string,
) {
  const stored = await app.db
    .select()
    .from(rehearsals)
    .where(eq(rehearsals.id, rehearsalId))
    .get()
  const journal = await app.db
    .select()
    .from(rehearsalLifecycleJournalEvents)
    .where(eq(rehearsalLifecycleJournalEvents.rehearsalId, rehearsalId))
    .orderBy(asc(rehearsalLifecycleJournalEvents.lifecycleVersion))
  return {
    lifecycleState: stored?.lifecycleState,
    journalEventTypes: journal.map((event) => event.eventType),
  }
}

const overdueStudentCommandCases = [
  {
    command: 'typed Stakeholder turn',
    storedState: REHEARSAL_LIFECYCLE_STATE.CONVERSING,
    run: async (
      app: LifecycleTestApp,
      {
        studentId,
        rehearsalId,
      }: Awaited<ReturnType<typeof seedOverdueRehearsal>>,
    ) => {
      expectDomainResultError(
        await replyToStudent(
          app,
          rehearsalId,
          studentId,
          'Late question',
          randomUUID(),
        ),
        RehearsalInteractionUnavailableError,
      )
    },
  },
  {
    command: 'Finalize carrying answers',
    storedState: REHEARSAL_LIFECYCLE_STATE.CONVERSING,
    run: async (
      app: LifecycleTestApp,
      {
        studentId,
        rehearsalId,
        activityId,
      }: Awaited<ReturnType<typeof seedOverdueRehearsal>>,
    ) => {
      expectDomainResultError(
        await finalizeRehearsal(app, rehearsalId, studentId, {
          confirmConversationEnd: true,
          answers: [
            {
              activityId,
              answer: { type: ANSWER_TYPE.FREE_TEXT, value: 'Late answer' },
            },
          ],
        }),
        RehearsalCannotBeFinalizedFromCurrentStateError,
      )
      assert.equal(
        (
          await app.db
            .select()
            .from(activityResponses)
            .where(eq(activityResponses.rehearsalId, rehearsalId))
            .all()
        ).length,
        0,
      )
    },
  },
  {
    command: 'Finalize',
    storedState: REHEARSAL_LIFECYCLE_STATE.CONVERSING,
    run: async (
      app: LifecycleTestApp,
      {
        studentId,
        rehearsalId,
      }: Awaited<ReturnType<typeof seedOverdueRehearsal>>,
    ) => {
      expectDomainResultError(
        await finalizeRehearsal(app, rehearsalId, studentId, {
          confirmConversationEnd: true,
          answers: [],
        }),
        RehearsalCannotBeFinalizedFromCurrentStateError,
      )
    },
  },
  {
    command: 'Start',
    storedState: REHEARSAL_LIFECYCLE_STATE.READY,
    run: async (
      app: LifecycleTestApp,
      {
        studentId,
        rehearsalId,
      }: Awaited<ReturnType<typeof seedOverdueRehearsal>>,
    ) => {
      expectDomainResultError(
        await startRehearsalConversation(app, rehearsalId, studentId, {
          initialInteractionMode: REHEARSAL_INITIAL_INTERACTION_MODE.TEXT,
          expectedLifecycleVersion: null,
        }),
        RehearsalCannotBeStartedFromCurrentStateError,
      )
    },
  },
  {
    command: 'clock read',
    storedState: REHEARSAL_LIFECYCLE_STATE.CONVERSING,
    run: async (
      app: LifecycleTestApp,
      {
        studentId,
        rehearsalId,
      }: Awaited<ReturnType<typeof seedOverdueRehearsal>>,
    ) => {
      const clock = expectDomainResultValue(
        await getRehearsalClock(app, rehearsalId, studentId),
      )
      assert.equal(clock.state, REHEARSAL_LIFECYCLE_STATE.EXPIRED)
      assert.equal(clock.remainingConversationSeconds, 0)
    },
  },
  {
    command: 'Room re-entry',
    storedState: REHEARSAL_LIFECYCLE_STATE.CONVERSING,
    run: async (
      app: LifecycleTestApp,
      {
        studentId,
        rehearsalId,
      }: Awaited<ReturnType<typeof seedOverdueRehearsal>>,
    ) => {
      const entry = expectDomainResultValue(
        await enterRoom(app, studentId, rehearsalId),
      )
      assert.equal(
        entry.rehearsal.lifecycleState,
        REHEARSAL_LIFECYCLE_STATE.EXPIRED,
      )
      assert.equal(
        entry.onboarding.interactionAccess.stakeholderConversationAllowed,
        false,
      )
      assert.equal(
        entry.onboarding.interactionAccess.rehearsalStartAllowed,
        false,
      )
    },
  },
] as const

test.each(overdueStudentCommandCases)(
  'the $command synchronizes its own overdue Rehearsal before authorizing',
  async ({ storedState, run }) => {
    const app = await createLifecycleTestApp()
    const seeded = await seedOverdueRehearsal(app, storedState)
    assert.deepEqual(
      await readRehearsalLifecycleEvidence(app, seeded.rehearsalId),
      {
        lifecycleState: storedState,
        journalEventTypes:
          storedState === REHEARSAL_LIFECYCLE_STATE.CONVERSING
            ? [
                REHEARSAL_LIFECYCLE_JOURNAL_EVENT_TYPE.READY,
                REHEARSAL_LIFECYCLE_JOURNAL_EVENT_TYPE.STARTED,
              ]
            : [REHEARSAL_LIFECYCLE_JOURNAL_EVENT_TYPE.READY],
      },
    )

    await run(app, seeded)

    // The command itself recorded the elapsed deadline, exactly once, even
    // though it refused or merely read.
    assert.deepEqual(
      await readRehearsalLifecycleEvidence(app, seeded.rehearsalId),
      {
        lifecycleState: REHEARSAL_LIFECYCLE_STATE.EXPIRED,
        journalEventTypes: [
          REHEARSAL_LIFECYCLE_JOURNAL_EVENT_TYPE.READY,
          ...(storedState === REHEARSAL_LIFECYCLE_STATE.CONVERSING
            ? [REHEARSAL_LIFECYCLE_JOURNAL_EVENT_TYPE.STARTED]
            : []),
          REHEARSAL_LIFECYCLE_JOURNAL_EVENT_TYPE.EXPIRED,
        ],
      },
    )
  },
)

test('the reconciler records an elapsed deadline once and is idempotent', async () => {
  const app = await createLifecycleTestApp()
  const { rehearsalId } = await seedOverdueRehearsal(
    app,
    REHEARSAL_LIFECYCLE_STATE.CONVERSING,
  )

  assert.deepEqual(
    await reconcileOverdueRehearsalLifecycleRecords(app, new Date()),
    { transitionCount: 1, refusals: [] },
  )
  assert.deepEqual(
    await reconcileOverdueRehearsalLifecycleRecords(app, new Date()),
    { transitionCount: 0, refusals: [] },
  )
  assert.deepEqual(await readRehearsalLifecycleEvidence(app, rehearsalId), {
    lifecycleState: REHEARSAL_LIFECYCLE_STATE.EXPIRED,
    journalEventTypes: [
      REHEARSAL_LIFECYCLE_JOURNAL_EVENT_TYPE.READY,
      REHEARSAL_LIFECYCLE_JOURNAL_EVENT_TYPE.STARTED,
      REHEARSAL_LIFECYCLE_JOURNAL_EVENT_TYPE.EXPIRED,
    ],
  })
})

test('the schema refuses corruption and the reconciler still synchronizes valid records', async () => {
  const app = await createLifecycleTestApp()
  const corrupted = await seedOverdueRehearsal(
    app,
    REHEARSAL_LIFECYCLE_STATE.CONVERSING,
  )
  const healthy = await seedOverdueRehearsal(
    app,
    REHEARSAL_LIFECYCLE_STATE.CONVERSING,
  )
  // Conversing without a Start instant violates the lifecycle invariants.
  await assert.rejects(() =>
    app.db
      .update(rehearsals)
      .set({ startedAt: null })
      .where(eq(rehearsals.id, corrupted.rehearsalId))
      .run(),
  )

  const report = await reconcileOverdueRehearsalLifecycleRecords(
    app,
    new Date(),
  )

  assert.equal(report.transitionCount, 2)
  assert.deepEqual(report.refusals, [])
  assert.equal(
    (await readRehearsalLifecycleEvidence(app, healthy.rehearsalId))
      .lifecycleState,
    REHEARSAL_LIFECYCLE_STATE.EXPIRED,
  )
  assert.equal(
    (await readRehearsalLifecycleEvidence(app, corrupted.rehearsalId))
      .lifecycleState,
    REHEARSAL_LIFECYCLE_STATE.EXPIRED,
  )
})

test('the conversation deadline transitions a Conversing Rehearsal to Completing without completing it', async () => {
  const app = await createLifecycleTestApp()
  const now = new Date()
  const instructorId = randomUUID()
  const studentId = randomUUID()
  const roomId = randomUUID()
  const activityId = randomUUID()
  await seedAfterBootReconciliationCommit(async () => {
    await app.db.insert(user).values([
      {
        id: instructorId,
        name: 'Instructor',
        email: `${instructorId}@example.com`,
        emailVerified: true,
        role: 'instructor',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: studentId,
        name: 'Student',
        email: `${studentId}@example.com`,
        emailVerified: true,
        role: 'student',
        createdAt: now,
        updatedAt: now,
      },
    ])
    await seedTestRoom(app.db, {
      id: roomId,
      instructorId,
      name: 'Elicitation',
      invitationCode: 'phase-code',
      activities: [
        {
          id: activityId,
          title: 'Requirements list',
          type: ACTIVITY_TYPE.FREE_TEXT,
          required: true,
          configuration: { prompt: 'List the requirements' },
        },
      ],
      lifecycleState: ROOM_LIFECYCLE_STATE.PUBLISHED,
      dueAt: new Date(now.getTime() + 3_600_000),
      authoringTimezone: 'America/Sao_Paulo',
      conversationDurationSeconds: 300,
      publishedAt: new Date(now.getTime() - 900_000),
      lifecycleVersion: 1,
      createdAt: new Date(now.getTime() - 900_000),
      updatedAt: now,
    })
  })

  const historicalReadyAt = new Date(now.getTime() - 900_000)
  const entered = {
    rehearsal: await seedTestRehearsal(app.db, {
      id: randomUUID(),
      roomId,
      studentId,
      readyAt: historicalReadyAt,
      createdAt: historicalReadyAt,
      lifecycleState: REHEARSAL_LIFECYCLE_STATE.CONVERSING,
      startedAt: new Date(now.getTime() - 600_000),
    }),
  }

  const resumed = expectDomainResultValue(
    await enterRoom(app, studentId, entered.rehearsal.id),
  )
  assert.equal(
    resumed.rehearsal.lifecycleState,
    REHEARSAL_LIFECYCLE_STATE.COMPLETING,
  )
  assert.equal(resumed.readOnlyReason, null)
  assert.notEqual(resumed.rehearsal.conversationEndedAt, null)

  // Stakeholder interaction is closed, but the Student can still answer
  // and deliver the answers with Finalize.
  expectDomainResultError(
    await replyToStudent(
      app,
      entered.rehearsal.id,
      studentId,
      'Too late to talk',
      randomUUID(),
    ),
    RehearsalCapabilityUnavailableInCurrentStateError,
  )

  // Completing still accepts Finalize, which is the only completion action.
  const finalized = expectDomainResultValue(
    await finalizeRehearsal(app, entered.rehearsal.id, studentId, {
      confirmConversationEnd: false,
      answers: [
        {
          activityId,
          answer: {
            type: ANSWER_TYPE.FREE_TEXT,
            value: 'Answered after the conversation',
          },
        },
      ],
    }),
  )
  assert.equal(finalized.lifecycleState, REHEARSAL_LIFECYCLE_STATE.COMPLETED)
  assert.deepEqual(
    expectDomainResultValue(
      await listActivityResponses(app, entered.rehearsal.id, studentId),
    ).map((response) => [response.activityId, response.answer]),
    [
      [
        activityId,
        {
          type: ANSWER_TYPE.FREE_TEXT,
          value: 'Answered after the conversation',
        },
      ],
    ],
  )
})
