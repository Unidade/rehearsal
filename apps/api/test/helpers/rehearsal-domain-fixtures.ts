import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import {
  ROOM_LIFECYCLE_STATE,
  REHEARSAL_LIFECYCLE_STATE,
  REHEARSAL_INITIAL_INTERACTION_MODE,
  REHEARSAL_LIFECYCLE_JOURNAL_EVENT_TYPE,
  type ActivityCreate,
} from '@rehearsal/shared'
import type { AppDatabase } from '../../src/db/database'
import {
  avatarAssetVersions,
  backgroundAssetVersions,
  roomExperienceConfigurations,
  roomStakeholders,
  rooms,
  rehearsals,
  rehearsalLifecycleJournalEvents,
} from '../../src/db/domain.schema'
import { persistRoomActivityDefinition } from '../../src/modules/activities/activity.repository'
import { VOICE_PROFILE } from '../../src/modules/live-agent/voice-profiles'

type RoomFixtureInput = Pick<
  typeof rooms.$inferSelect,
  'id' | 'instructorId' | 'name'
> &
  Partial<typeof rooms.$inferSelect> & {
    activities?: ActivityCreate[]
    voiceEnabled?: boolean
    automaticFeedbackVisible?: boolean
    firstMessage?: string
  }

/** Builds valid owned definitions before publication; it never disables schema guards. */
export function seedTestRoom(database: AppDatabase, input: RoomFixtureInput) {
  return database.transaction(async (transaction) => {
    const dueAt = input.dueAt ?? new Date(Date.now() + 3_600_000)
    const publishedAt = new Date(
      Math.min(
        (input.publishedAt ?? input.createdAt ?? new Date()).getTime(),
        dueAt.getTime() - 1_000,
      ),
    )
    const createdAt = new Date(
      Math.min(
        (input.createdAt ?? publishedAt).getTime(),
        publishedAt.getTime(),
      ),
    )
    await transaction
      .insert(rooms)
      .values({
        id: input.id,
        instructorId: input.instructorId,
        name: input.name,
        invitationCode: input.invitationCode ?? randomUUID(),
        dueAt,
        authoringTimezone: input.authoringTimezone ?? 'UTC',
        conversationDurationSeconds: input.conversationDurationSeconds ?? 900,
        createdAt,
        updatedAt: createdAt,
      })
      .run()
    const avatar = await transaction.select().from(avatarAssetVersions).get()
    const background = await transaction
      .select()
      .from(backgroundAssetVersions)
      .get()
    if (!avatar || !background)
      throw new Error('provision the test catalog before seeding Rooms')
    await transaction
      .insert(roomStakeholders)
      .values({
        roomId: input.id,
        name: 'Stakeholder',
        systemPrompt: 'Stay in character.',
        firstMessage: input.firstMessage ?? 'Hello.',
        createdAt,
        updatedAt: createdAt,
      })
      .run()
    await transaction
      .insert(roomExperienceConfigurations)
      .values({
        roomId: input.id,
        avatarAssetVersionId: avatar.id,
        backgroundAssetVersionId: background.id,
        speechProfileVersionId: `${VOICE_PROFILE.PORTUGUESE_MALE}:v1`,
        voiceEnabled: input.voiceEnabled ?? true,
        automaticFeedbackVisible: input.automaticFeedbackVisible ?? false,
        createdAt,
        updatedAt: createdAt,
      })
      .run()
    for (const [position, activity] of (input.activities ?? []).entries())
      await persistRoomActivityDefinition(
        transaction,
        input.id,
        activity,
        position,
        createdAt,
      )
    if (input.lifecycleState !== ROOM_LIFECYCLE_STATE.DRAFT) {
      await transaction
        .update(rooms)
        .set({
          lifecycleState: ROOM_LIFECYCLE_STATE.PUBLISHED,
          publishedAt,
          lifecycleVersion: input.lifecycleVersion ?? 1,
          updatedAt: publishedAt,
        })
        .where(eq(rooms.id, input.id))
        .run()
    }
    if (input.lifecycleState === ROOM_LIFECYCLE_STATE.ARCHIVED) {
      const archivedAt = new Date(
        Math.max(
          (input.archivedAt ?? new Date()).getTime(),
          publishedAt.getTime(),
        ),
      )
      await transaction
        .update(rooms)
        .set({
          lifecycleState: ROOM_LIFECYCLE_STATE.ARCHIVED,
          archivedAt,
          updatedAt: archivedAt,
          lifecycleVersion: input.lifecycleVersion ?? 2,
        })
        .where(eq(rooms.id, input.id))
        .run()
    }
    return (await transaction
      .select()
      .from(rooms)
      .where(eq(rooms.id, input.id))
      .get())!
  })
}

type RehearsalFixtureInput = Pick<
  typeof rehearsals.$inferSelect,
  'id' | 'roomId' | 'studentId'
> &
  Partial<typeof rehearsals.$inferSelect>
export function seedTestRehearsal(
  database: AppDatabase,
  input: RehearsalFixtureInput,
) {
  return database.transaction(async (transaction) => {
    const readyAt =
      input.readyAt ?? input.startedAt ?? input.createdAt ?? new Date()
    const createdAt = input.createdAt ?? readyAt
    await transaction
      .insert(rehearsals)
      .values({
        id: input.id,
        roomId: input.roomId,
        studentId: input.studentId,
        readyAt,
        createdAt,
        updatedAt: new Date(Math.max(createdAt.getTime(), readyAt.getTime())),
        lifecycleVersion: 1,
      })
      .run()
    await transaction
      .insert(rehearsalLifecycleJournalEvents)
      .values({
        id: randomUUID(),
        rehearsalId: input.id,
        eventType: REHEARSAL_LIFECYCLE_JOURNAL_EVENT_TYPE.READY,
        lifecycleVersion: 1,
        occurredAt: readyAt,
      })
      .run()
    if (
      input.lifecycleState &&
      input.lifecycleState !== REHEARSAL_LIFECYCLE_STATE.READY
    ) {
      const startedAt =
        input.startedAt ??
        (input.lifecycleState === REHEARSAL_LIFECYCLE_STATE.CONVERSING ||
        input.lifecycleState === REHEARSAL_LIFECYCLE_STATE.COMPLETING ||
        input.lifecycleState === REHEARSAL_LIFECYCLE_STATE.COMPLETED
          ? readyAt
          : null)
      await transaction
        .update(rehearsals)
        .set({
          lifecycleState: input.lifecycleState,
          startedAt,
          initialInteractionMode: startedAt
            ? (input.initialInteractionMode ??
              REHEARSAL_INITIAL_INTERACTION_MODE.TEXT)
            : null,
          conversationEndedAt:
            input.conversationEndedAt ??
            (input.lifecycleState === REHEARSAL_LIFECYCLE_STATE.COMPLETING ||
            input.lifecycleState === REHEARSAL_LIFECYCLE_STATE.COMPLETED
              ? startedAt
              : null),
          completedAt: input.completedAt ?? null,
          expiredAt: input.expiredAt ?? null,
          archivedAt: input.archivedAt ?? null,
          lifecycleVersion: input.lifecycleVersion ?? 2,
          updatedAt: input.updatedAt ?? startedAt ?? readyAt,
        })
        .where(eq(rehearsals.id, input.id))
        .run()
    }
    if (input.lifecycleState === REHEARSAL_LIFECYCLE_STATE.CONVERSING) {
      await transaction
        .insert(rehearsalLifecycleJournalEvents)
        .values({
          id: randomUUID(),
          rehearsalId: input.id,
          eventType: REHEARSAL_LIFECYCLE_JOURNAL_EVENT_TYPE.STARTED,
          lifecycleVersion: input.lifecycleVersion ?? 2,
          occurredAt: input.startedAt ?? readyAt,
        })
        .run()
    }
    return (await transaction
      .select()
      .from(rehearsals)
      .where(eq(rehearsals.id, input.id))
      .get())!
  })
}
