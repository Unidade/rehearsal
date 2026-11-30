import { seedTestRoom } from '../helpers/rehearsal-domain-fixtures'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { onTestFinished, test, vi } from 'vitest'
import { asc, eq } from 'drizzle-orm'
import {
  REHEARSAL_INITIAL_INTERACTION_MODE,
  REHEARSAL_LIFECYCLE_JOURNAL_EVENT_TYPE,
  REHEARSAL_LIFECYCLE_STATE,
  ROOM_LIFECYCLE_STATE,
} from '@rehearsal/shared'
import { user } from '../../src/db/auth.schema'
import {
  rehearsalLifecycleJournalEvents,
  rehearsals,
} from '../../src/db/domain.schema'
import { enterRoom } from '../../src/modules/rehearsals/rehearsal-entry.service'
import { startRehearsalConversation } from '../../src/modules/rehearsals/rehearsal.service'
import {
  expectDomainResultError,
  expectDomainResultValue,
} from '../helpers/domain-result'
import {
  RehearsalCannotBeStartedFromCurrentStateError,
  RehearsalLifecycleVersionConflictError,
} from '../../src/modules/rehearsals/rehearsal-lifecycle'
import {
  buildRehearsalTestServer,
  seedAfterBootReconciliationCommit,
} from '../helpers/rehearsal-test-server'

async function createRehearsalStartTestApp() {
  const server = await buildRehearsalTestServer()
  onTestFinished(() => server.closeRehearsalTestServer())
  return server.app
}

async function seedPublishedRoomForRehearsalStart(
  app: Awaited<ReturnType<typeof createRehearsalStartTestApp>>,
) {
  const now = new Date()
  const instructorId = randomUUID()
  const studentId = randomUUID()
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
  })
  const roomId = randomUUID()
  await seedTestRoom(app.db, {
    id: roomId,
    instructorId,
    name: 'Interview',
    invitationCode: `start-${roomId}`,
    lifecycleState: ROOM_LIFECYCLE_STATE.PUBLISHED,
    dueAt: new Date(now.getTime() + 3_600_000),
    authoringTimezone: 'America/Sao_Paulo',
    conversationDurationSeconds: 900,
    publishedAt: now,
    lifecycleVersion: 1,
    createdAt: now,
    updatedAt: now,
  })
  return { roomId, studentId, invitationCode: `start-${roomId}` }
}

test('Room entry consumes no conversation time and Start persists timing, mode, and journal evidence', async () => {
  const app = await createRehearsalStartTestApp()
  const { studentId, invitationCode } =
    await seedPublishedRoomForRehearsalStart(app)
  const entered = expectDomainResultValue(
    await enterRoom(app, studentId, invitationCode),
  )
  const rehearsalId = entered.rehearsal.id

  assert.equal(
    entered.rehearsal.lifecycleState,
    REHEARSAL_LIFECYCLE_STATE.READY,
  )
  assert.equal(entered.onboarding.clock.startedAt, null)
  assert.equal(entered.onboarding.clock.remainingConversationSeconds, 900)
  assert.equal(
    expectDomainResultValue(await enterRoom(app, studentId, rehearsalId))
      .onboarding.clock.startedAt,
    null,
  )

  const started = expectDomainResultValue(
    await startRehearsalConversation(app, rehearsalId, studentId, {
      initialInteractionMode: REHEARSAL_INITIAL_INTERACTION_MODE.VOICE,
      expectedLifecycleVersion: entered.onboarding.clock.lifecycleVersion,
    }),
  )
  assert.equal(started.state, REHEARSAL_LIFECYCLE_STATE.CONVERSING)
  assert.notEqual(started.startedAt, null)
  assert.equal(
    started.initialInteractionMode,
    REHEARSAL_INITIAL_INTERACTION_MODE.VOICE,
  )
  assert.equal(
    started.effectiveConversationEndAt,
    new Date(
      new Date(started.startedAt ?? '').getTime() + 900_000,
    ).toISOString(),
  )

  const persisted = await app.db
    .select()
    .from(rehearsals)
    .where(eq(rehearsals.id, rehearsalId))
    .get()
  assert.equal(persisted?.startedAt?.toISOString(), started.startedAt)
  assert.equal(
    persisted?.initialInteractionMode,
    REHEARSAL_INITIAL_INTERACTION_MODE.VOICE,
  )
  const journal = await app.db
    .select()
    .from(rehearsalLifecycleJournalEvents)
    .where(eq(rehearsalLifecycleJournalEvents.rehearsalId, rehearsalId))
    .orderBy(asc(rehearsalLifecycleJournalEvents.lifecycleVersion))
  assert.deepEqual(
    journal.map((event) => event.eventType),
    [
      REHEARSAL_LIFECYCLE_JOURNAL_EVENT_TYPE.READY,
      REHEARSAL_LIFECYCLE_JOURNAL_EVENT_TYPE.STARTED,
    ],
  )
})

test('Start is idempotent and rejects a stale lifecycle version', async () => {
  const app = await createRehearsalStartTestApp()
  const { studentId, invitationCode } =
    await seedPublishedRoomForRehearsalStart(app)
  const entered = expectDomainResultValue(
    await enterRoom(app, studentId, invitationCode),
  )
  const command = {
    initialInteractionMode: REHEARSAL_INITIAL_INTERACTION_MODE.TEXT,
    expectedLifecycleVersion: entered.onboarding.clock.lifecycleVersion,
  }
  const started = expectDomainResultValue(
    await startRehearsalConversation(
      app,
      entered.rehearsal.id,
      studentId,
      command,
    ),
  )

  expectDomainResultError(
    await startRehearsalConversation(
      app,
      entered.rehearsal.id,
      studentId,
      command,
    ),
    RehearsalLifecycleVersionConflictError,
  )
  const retried = expectDomainResultValue(
    await startRehearsalConversation(app, entered.rehearsal.id, studentId, {
      initialInteractionMode: REHEARSAL_INITIAL_INTERACTION_MODE.VOICE,
      expectedLifecycleVersion: null,
    }),
  )
  assert.equal(retried.startedAt, started.startedAt)
  assert.equal(retried.lifecycleVersion, started.lifecycleVersion)
  assert.equal(
    retried.initialInteractionMode,
    REHEARSAL_INITIAL_INTERACTION_MODE.TEXT,
  )
})

test('a terminal Rehearsal cannot be started', async () => {
  const app = await createRehearsalStartTestApp()
  const { studentId, invitationCode } =
    await seedPublishedRoomForRehearsalStart(app)
  const entered = expectDomainResultValue(
    await enterRoom(app, studentId, invitationCode),
  )
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(Date.now() + 3_602_000))
  onTestFinished(() => {
    vi.useRealTimers()
  })

  expectDomainResultError(
    await startRehearsalConversation(app, entered.rehearsal.id, studentId, {
      initialInteractionMode: REHEARSAL_INITIAL_INTERACTION_MODE.TEXT,
      expectedLifecycleVersion: null,
    }),
    RehearsalCannotBeStartedFromCurrentStateError,
  )
  assert.equal(
    (
      await app.db
        .select()
        .from(rehearsals)
        .where(eq(rehearsals.id, entered.rehearsal.id))
        .get()
    )?.lifecycleState,
    REHEARSAL_LIFECYCLE_STATE.EXPIRED,
  )
})
