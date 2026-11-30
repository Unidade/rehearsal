import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { onTestFinished, test, vi } from 'vitest'
import { asc, eq } from 'drizzle-orm'
import {
  ACTIVITY_TYPE,
  REHEARSAL_LIFECYCLE_STATE,
  ROOM_LIFECYCLE_JOURNAL_EVENT_TYPE,
  ROOM_LIFECYCLE_STATE,
} from '@rehearsal/shared'
import { user } from '../../src/db/auth.schema'
import {
  rehearsals,
  roomActivities,
  roomDueDateExtensions,
  roomLifecycleJournalEvents,
  rooms,
  roomExperienceConfigurations,
  speechProfileVersions,
} from '../../src/db/domain.schema'
import { VOICE_PROFILE } from '../../src/modules/live-agent/voice-profiles'
import {
  createScenario,
  duplicateRoom,
} from '../../src/modules/scenarios/scenario.service'
import {
  archiveRoom,
  deleteRoom,
  extendRoomDueDate,
  publishRoom,
  updateRoomDraft,
} from '../../src/modules/rooms/room.service'
import { enterRoom } from '../../src/modules/rehearsals/rehearsal-entry.service'
import { RehearsalEntryRoomUnavailableError } from '../../src/modules/rehearsals/rehearsal-error'
import {
  RehearsalRoomCannotBeEditedFromCurrentStateError,
  RehearsalRoomDeletionConfirmationRequiredError,
  RehearsalRoomDueDateHasElapsedError,
  RehearsalRoomDueDateMustBeExtendedError,
  RehearsalRoomPublicationRequirementsMissingError,
} from '../../src/modules/rooms/room-lifecycle'
import {
  expectDomainResultError,
  expectDomainResultValue,
} from '../helpers/domain-result'
import {
  buildRehearsalTestServer,
  seedAfterBootReconciliationCommit,
} from '../helpers/rehearsal-test-server'

async function buildSchedulingApp() {
  const server = await buildRehearsalTestServer()
  onTestFinished(() => server.closeRehearsalTestServer())
  return server.app
}

function scenarioDraft(name: string) {
  return {
    name,
    dueAt: null,
    authoringTimezone: 'America/Sao_Paulo',
    conversationDurationSeconds: 1_800,
    stakeholder: {
      name: 'Ana, gerente de operações',
      description: 'Responsável pelo estoque',
      systemPrompt: 'Responda como a gerente de operações.',
      firstMessage: 'Olá, podemos começar.',
      avatarAssetVersionId: 'stakeholder-01:v1',
      backgroundAssetVersionId: 'office-executive:v1',
      speechProfileId: VOICE_PROFILE.PORTUGUESE_MALE,
      automaticFeedbackVisible: false,
    },
    activities: [
      {
        title: 'Requisitos',
        type: ACTIVITY_TYPE.FREE_TEXT,
        configuration: { prompt: 'Liste os requisitos.' },
      },
    ],
  }
}

test('a Room is scheduled, published, extended, and archived through explicit lifecycle commands', async () => {
  const app = await buildSchedulingApp()
  // Persisted timestamps are second-precision, so the fixtures avoid milliseconds.
  const now = new Date(Math.floor(Date.now() / 1_000) * 1_000)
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
  const created = expectDomainResultValue(
    await createScenario(app, instructorId, scenarioDraft('Elicitação')),
  )
  assert.equal(created.lifecycleState, ROOM_LIFECYCLE_STATE.DRAFT)

  // Publication requires a future due date, a valid IANA zone, and a duration.
  expectDomainResultError(
    await publishRoom(app, created.id, {
      dueAt: new Date(now.getTime() - 1_000),
      authoringTimezone: 'not/a-timezone',
      conversationDurationSeconds: 1_800,
    }),
    RehearsalRoomPublicationRequirementsMissingError,
  )

  const dueAt = new Date(now.getTime() + 3_600_000)
  const published = expectDomainResultValue(
    await publishRoom(app, created.id, {
      dueAt,
      authoringTimezone: 'America/Sao_Paulo',
      conversationDurationSeconds: 1_800,
    }),
  )
  assert.equal(published.lifecycleState, ROOM_LIFECYCLE_STATE.PUBLISHED)
  assert.equal(published.dueAt, dueAt.toISOString())
  assert.equal(published.conversationDurationSeconds, 1_800)

  // The published experience is frozen.
  expectDomainResultError(
    await updateRoomDraft(app, created.id, { name: 'Reescrita' }),
    RehearsalRoomCannotBeEditedFromCurrentStateError,
  )

  const entered = expectDomainResultValue(
    await enterRoom(app, studentId, created.invitationCode),
  )
  assert.equal(
    entered.rehearsal.lifecycleState,
    REHEARSAL_LIFECYCLE_STATE.READY,
  )

  // A due date only ever moves later.
  expectDomainResultError(
    await extendRoomDueDate(
      app,
      created.id,
      instructorId,
      new Date(now.getTime() + 60_000),
    ),
    RehearsalRoomDueDateMustBeExtendedError,
  )
  const extendedDueAt = new Date(now.getTime() + 7_200_000)
  const extended = expectDomainResultValue(
    await extendRoomDueDate(app, created.id, instructorId, extendedDueAt),
  )
  assert.equal(extended.dueAt, extendedDueAt.toISOString())
  const extensionRows = await app.db
    .select()
    .from(roomDueDateExtensions)
    .where(eq(roomDueDateExtensions.roomId, created.id))
  assert.equal(extensionRows.length, 1)
  assert.equal(extensionRows[0].previousDueAt.getTime(), dueAt.getTime())
  assert.equal(
    (
      await app.db
        .select()
        .from(roomLifecycleJournalEvents)
        .where(
          eq(
            roomLifecycleJournalEvents.lifecycleVersion,
            extensionRows[0].roomLifecycleVersion,
          ),
        )
        .get()
    )?.actorId,
    instructorId,
  )

  // Duplication yields an independent Draft with its own Room Activities.
  const duplicated = expectDomainResultValue(
    await duplicateRoom(app, instructorId, created.id),
  )
  assert.equal(duplicated.lifecycleState, ROOM_LIFECYCLE_STATE.DRAFT)
  assert.notEqual(duplicated.invitationCode, created.invitationCode)
  const [sourceActivity] = await app.db
    .select()
    .from(roomActivities)
    .where(eq(roomActivities.roomId, created.id))
  const [copiedActivity] = await app.db
    .select()
    .from(roomActivities)
    .where(eq(roomActivities.roomId, duplicated.id))
  assert.notEqual(sourceActivity.id, copiedActivity.id)
  assert.equal((await app.db.select().from(roomActivities)).length, 2)

  // Archival stops new Rehearsals and archives every unfinished one.
  const archived = expectDomainResultValue(await archiveRoom(app, created.id))
  assert.equal(archived.lifecycleState, ROOM_LIFECYCLE_STATE.ARCHIVED)
  assert.equal(archived.archivedRehearsalCount, 1)
  assert.equal(
    (
      await app.db
        .select()
        .from(rehearsals)
        .where(eq(rehearsals.id, entered.rehearsal.id))
        .get()
    )?.lifecycleState,
    REHEARSAL_LIFECYCLE_STATE.ARCHIVED,
  )
  expectDomainResultError(
    await enterRoom(app, randomUUID(), created.invitationCode),
    RehearsalEntryRoomUnavailableError,
  )

  const journal = await app.db
    .select()
    .from(roomLifecycleJournalEvents)
    .where(eq(roomLifecycleJournalEvents.roomId, created.id))
    .orderBy(asc(roomLifecycleJournalEvents.lifecycleVersion))
  assert.deepEqual(
    journal.map((event) => event.eventType),
    [
      ROOM_LIFECYCLE_JOURNAL_EVENT_TYPE.PUBLISHED,
      ROOM_LIFECYCLE_JOURNAL_EVENT_TYPE.DUE_DATE_EXTENDED,
      ROOM_LIFECYCLE_JOURNAL_EVENT_TYPE.ARCHIVED,
    ],
  )

  // Deleting Evidence is explicit and irreversible.
  expectDomainResultError(
    await deleteRoom(app, created.id, false),
    RehearsalRoomDeletionConfirmationRequiredError,
  )
  expectDomainResultValue(await deleteRoom(app, created.id, true))
  assert.equal(
    await app.db.select().from(rooms).where(eq(rooms.id, created.id)).get(),
    undefined,
  )
  assert.equal(
    (
      await app.db
        .select()
        .from(rehearsals)
        .where(eq(rehearsals.roomId, created.id))
    ).length,
    0,
  )
})

test('an elapsed Room due date expires the invitation for new Students', async () => {
  const app = await buildSchedulingApp()
  // Persisted timestamps are second-precision, so the fixtures avoid milliseconds.
  const now = new Date(Math.floor(Date.now() / 1_000) * 1_000)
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
  const created = expectDomainResultValue(
    await createScenario(app, instructorId, scenarioDraft('Prazo curto')),
  )
  expectDomainResultValue(
    await publishRoom(app, created.id, {
      dueAt: new Date(now.getTime() + 3_600_000),
      authoringTimezone: 'America/Sao_Paulo',
      conversationDurationSeconds: 1_800,
    }),
  )
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(Date.now() + 3_602_000))
  onTestFinished(() => {
    vi.useRealTimers()
  })

  expectDomainResultError(
    await enterRoom(app, studentId, created.invitationCode),
    RehearsalEntryRoomUnavailableError,
  )
  // An elapsed due date can never be extended back into life.
  expectDomainResultError(
    await extendRoomDueDate(
      app,
      created.id,
      instructorId,
      new Date(now.getTime() + 86_400_000),
    ),
    RehearsalRoomDueDateHasElapsedError,
  )
})

test('publication pins the current speech version and freezes the Room reference', async () => {
  const app = await buildSchedulingApp()
  const instructorId = randomUUID()
  await seedAfterBootReconciliationCommit(() =>
    app.db.insert(user).values({
      id: instructorId,
      name: 'Instructor',
      email: `${instructorId}@example.com`,
      role: 'instructor',
    }),
  )
  const room = expectDomainResultValue(
    await createScenario(app, instructorId, scenarioDraft('Pinned speech')),
  )
  const original = await app.db
    .select()
    .from(speechProfileVersions)
    .where(eq(speechProfileVersions.id, 'male-pt-br:v1'))
    .get()
  assert.ok(original)
  await app.db.transaction(async (tx) => {
    await tx
      .update(speechProfileVersions)
      .set({ current: false })
      .where(eq(speechProfileVersions.id, original.id))
      .run()
    await tx
      .insert(speechProfileVersions)
      .values({ ...original, id: 'male-pt-br:v2', version: 2, current: true })
      .run()
  })
  const command = {
    dueAt: new Date(Date.now() + 3_600_000),
    authoringTimezone: 'UTC',
    conversationDurationSeconds: 900,
  }
  expectDomainResultValue(await publishRoom(app, room.id, command))
  const pinned = await app.db
    .select()
    .from(roomExperienceConfigurations)
    .where(eq(roomExperienceConfigurations.roomId, room.id))
    .get()
  assert.equal(pinned?.speechProfileVersionId, 'male-pt-br:v2')
  await assert.rejects(() =>
    app.db
      .update(roomExperienceConfigurations)
      .set({ speechProfileVersionId: original.id })
      .where(eq(roomExperienceConfigurations.roomId, room.id))
      .run(),
  )
})
