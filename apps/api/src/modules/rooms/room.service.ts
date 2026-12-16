import { findRehearsalVisualAssets } from '../rehearsal-assets/rehearsal-asset.service.js'
import { findStoredSpeechProfile } from '../rehearsal-assets/rehearsal-catalog.repository.js'
import { randomUUID } from 'node:crypto'
import { desc, eq } from 'drizzle-orm'
import type { FastifyInstance } from 'fastify'
import {
  ACTIVITY_TYPE,
  ROOM_LIFECYCLE_JOURNAL_EVENT_TYPE,
  USER_ROLE,
  type RoomLifecycleJournalEventType,
} from '@rehearsal/shared'
import { Result } from 'better-result'
import {
  runDatabaseResultTransaction,
  type AppDatabase,
  type AppDatabaseTransaction,
} from '../../db/database.js'
import {
  rehearsals,
  roomStakeholders,
  roomExperienceConfigurations,
  roomActivities,
  roomActivityOptions,
  roomActivityChoiceRules,
  roomDueDateExtensions,
  speechProfileVersions,
  roomLifecycleJournalEvents,
  rooms,
} from '../../db/domain.schema.js'
import { RehearsalRoomNotFoundError } from './room-error.js'
import {
  archiveRehearsalRoom,
  authorizeRehearsalRoomDeletion,
  authorizeRehearsalRoomDraftEdit,
  extendRehearsalRoomDueDate,
  listRehearsalRoomAllowedCommands,
  publishRehearsalRoom,
  type RehearsalRoomLifecycleSnapshot,
} from './room-lifecycle.js'
import {
  archiveRoomRehearsalLifecycleRecords,
  currentRehearsalLifecycleInstant,
} from '../rehearsals/rehearsal-lifecycle.repository.js'
import { endRehearsalLiveSession } from '../live-agent/live-agent-session.service.js'

type RoomRow = typeof rooms.$inferSelect

export type RehearsalRoomDraftWrite = {
  name?: string
  invitationCode?: string
  dueAt?: Date | null
  authoringTimezone?: string | null
  conversationDurationSeconds?: number | null
}

export type RehearsalRoomPublicationCommand = {
  dueAt: Date
  authoringTimezone: string
  conversationDurationSeconds: number
}

/**
 * `ownerView` is the owning Instructor's projection: it carries the invitation
 * code and the commands the Room accepts. A Student sees neither.
 */
function presentRoom(row: RoomRow, ownerView = true) {
  return {
    id: row.id,
    name: row.name,
    instructorId: row.instructorId,
    invitationCode: ownerView ? row.invitationCode : null,
    lifecycleState: row.lifecycleState,
    dueAt: row.dueAt?.toISOString() ?? null,
    authoringTimezone: row.authoringTimezone,
    conversationDurationSeconds: row.conversationDurationSeconds,
    publishedAt: row.publishedAt?.toISOString() ?? null,
    archivedAt: row.archivedAt?.toISOString() ?? null,
    lifecycleVersion: row.lifecycleVersion,
    allowedCommands: ownerView
      ? listRehearsalRoomAllowedCommands(
          toRehearsalRoomLifecycleSnapshot(row),
          new Date(),
        )
      : [],
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

function toRehearsalRoomLifecycleSnapshot(
  row: RoomRow,
): RehearsalRoomLifecycleSnapshot {
  return {
    state: row.lifecycleState,
    dueAt: row.dueAt,
    authoringTimezone: row.authoringTimezone,
    conversationDurationSeconds: row.conversationDurationSeconds,
    publishedAt: row.publishedAt,
    archivedAt: row.archivedAt,
    version: row.lifecycleVersion,
  }
}

async function appendRoomLifecycleJournalEvent(
  transaction: AppDatabaseTransaction,
  room: RoomRow,
  eventType: RoomLifecycleJournalEventType,
  lifecycleVersion: number,
  occurredAt: Date,
) {
  await transaction
    .insert(roomLifecycleJournalEvents)
    .values({
      id: randomUUID(),
      roomId: room.id,
      actorId: room.instructorId,
      eventType,
      lifecycleVersion,
      occurredAt,
    })
    .run()
}

async function findRoom(
  database: AppDatabase | AppDatabaseTransaction,
  roomId: string,
): Promise<Result<RoomRow, RehearsalRoomNotFoundError>> {
  const row = await database
    .select()
    .from(rooms)
    .where(eq(rooms.id, roomId))
    .get()
  return row
    ? Result.ok(row)
    : Result.err(new RehearsalRoomNotFoundError({ roomId }))
}

export async function listVisibleRooms(
  fastify: FastifyInstance,
  actor: { userId: string; role: string },
) {
  if (actor.role === USER_ROLE.INSTRUCTOR) {
    return (
      await fastify.db
        .select()
        .from(rooms)
        .where(eq(rooms.instructorId, actor.userId))
        .orderBy(desc(rooms.createdAt))
    ).map((room) => presentRoom(room))
  }
  const rows = await fastify.db
    .select({ room: rooms })
    .from(rehearsals)
    .innerJoin(rooms, eq(rooms.id, rehearsals.roomId))
    .where(eq(rehearsals.studentId, actor.userId))
    .orderBy(desc(rooms.createdAt))
  return rows.map(({ room }) => presentRoom(room, false))
}

export async function getRoom(
  fastify: FastifyInstance,
  roomId: string,
  ownerView: boolean,
) {
  return (await findRoom(fastify.db, roomId)).map((room) =>
    presentRoom(room, ownerView),
  )
}

/**
 * Authoring writes reach persistence only while the Room is a Draft; a
 * Published Room's experience, schedule, and duration are immutable.
 */
export async function updateRoomDraft(
  fastify: FastifyInstance,
  roomId: string,
  input: RehearsalRoomDraftWrite,
) {
  return runDatabaseResultTransaction(fastify.db, async (transaction) => {
    const existingResult = await findRoom(transaction, roomId)
    if (existingResult.isErr()) return existingResult
    const editResult = authorizeRehearsalRoomDraftEdit(
      toRehearsalRoomLifecycleSnapshot(existingResult.value),
    )
    if (editResult.isErr()) return editResult

    const changes: Partial<typeof rooms.$inferInsert> = {
      updatedAt: new Date(),
    }
    if (input.name !== undefined) changes.name = input.name
    if (input.invitationCode !== undefined)
      changes.invitationCode = input.invitationCode
    if (input.dueAt !== undefined) changes.dueAt = input.dueAt
    if (input.authoringTimezone !== undefined)
      changes.authoringTimezone = input.authoringTimezone
    if (input.conversationDurationSeconds !== undefined)
      changes.conversationDurationSeconds = input.conversationDurationSeconds
    return Result.ok(
      presentRoom(
        await transaction
          .update(rooms)
          .set(changes)
          .where(eq(rooms.id, roomId))
          .returning()
          .get(),
      ),
    )
  })
}

export async function publishRoom(
  fastify: FastifyInstance,
  roomId: string,
  command: RehearsalRoomPublicationCommand,
) {
  return runDatabaseResultTransaction(fastify.db, async (tx) => {
    const existingResult = await findRoom(tx, roomId)
    if (existingResult.isErr()) return existingResult
    const existing = existingResult.value
    const now = currentRehearsalLifecycleInstant()
    const stakeholder = await tx
      .select()
      .from(roomStakeholders)
      .where(eq(roomStakeholders.roomId, roomId))
      .get()
    const configuration = await tx
      .select()
      .from(roomExperienceConfigurations)
      .where(eq(roomExperienceConfigurations.roomId, roomId))
      .get()
    let speechProfileVersionId: string | undefined
    let experienceComplete = Boolean(stakeholder && configuration)
    if (configuration) {
      const visuals = await findRehearsalVisualAssets(
        tx,
        configuration.avatarAssetVersionId,
        configuration.backgroundAssetVersionId,
      )
      const selectedVersion = await tx
        .select()
        .from(speechProfileVersions)
        .where(
          eq(speechProfileVersions.id, configuration.speechProfileVersionId),
        )
        .get()
      if (!selectedVersion)
        throw new Error('Room speech profile version is missing')
      const speechProfile = await findStoredSpeechProfile(
        tx,
        selectedVersion.profileId,
      )
      experienceComplete =
        experienceComplete &&
        visuals.avatar?.enabled === true &&
        visuals.background?.enabled === true &&
        speechProfile.isOk()
      if (speechProfile.isOk())
        speechProfileVersionId = speechProfile.value.versionId
    }
    const activities = await tx
      .select()
      .from(roomActivities)
      .where(eq(roomActivities.roomId, roomId))
      .all()
    for (const activity of activities) {
      if (activity.type !== ACTIVITY_TYPE.SINGLE_CHOICE) continue
      const options = await tx
        .select()
        .from(roomActivityOptions)
        .where(eq(roomActivityOptions.activityId, activity.id))
        .all()
      const rule = await tx
        .select()
        .from(roomActivityChoiceRules)
        .where(eq(roomActivityChoiceRules.activityId, activity.id))
        .get()
      if (
        options.length < 2 ||
        !rule ||
        !options.some((option) => option.optionId === rule.correctOptionId)
      )
        experienceComplete = false
    }
    const publicationResult = publishRehearsalRoom(
      toRehearsalRoomLifecycleSnapshot(existing),
      { ...command, experienceComplete },
      now,
    )
    if (publicationResult.isErr()) return publicationResult
    if (speechProfileVersionId)
      await tx
        .update(roomExperienceConfigurations)
        .set({ speechProfileVersionId })
        .where(eq(roomExperienceConfigurations.roomId, roomId))
        .run()
    const published = publicationResult.value
    const row = await tx
      .update(rooms)
      .set({
        lifecycleState: published.state,
        dueAt: published.dueAt,
        authoringTimezone: published.authoringTimezone,
        conversationDurationSeconds: published.conversationDurationSeconds,
        publishedAt: published.publishedAt,
        lifecycleVersion: published.version,
        updatedAt: now,
      })
      .where(eq(rooms.id, roomId))
      .returning()
      .get()
    await appendRoomLifecycleJournalEvent(
      tx,
      row,
      ROOM_LIFECYCLE_JOURNAL_EVENT_TYPE.PUBLISHED,
      published.version,
      now,
    )
    return Result.ok(presentRoom(row))
  })
}

/**
 * An on-time extension moves the deadline later and restores the remaining
 * configured conversation time of every still-running Rehearsal, because the
 * effective conversation end is derived from the current Room due date.
 */
export async function extendRoomDueDate(
  fastify: FastifyInstance,
  roomId: string,
  instructorId: string,
  requestedDueAt: Date,
) {
  return runDatabaseResultTransaction(fastify.db, async (tx) => {
    const existingResult = await findRoom(tx, roomId)
    if (existingResult.isErr()) return existingResult
    const existing = existingResult.value
    if (existing.instructorId !== instructorId)
      return Result.err(new RehearsalRoomNotFoundError({ roomId }))
    const now = currentRehearsalLifecycleInstant()
    const snapshot = toRehearsalRoomLifecycleSnapshot(existing)
    const extensionResult = extendRehearsalRoomDueDate(
      snapshot,
      requestedDueAt,
      now,
    )
    if (extensionResult.isErr()) return extensionResult
    const extended = extensionResult.value
    const row = await tx
      .update(rooms)
      .set({
        dueAt: extended.dueAt,
        lifecycleVersion: extended.version,
        updatedAt: now,
      })
      .where(eq(rooms.id, roomId))
      .returning()
      .get()
    await appendRoomLifecycleJournalEvent(
      tx,
      row,
      ROOM_LIFECYCLE_JOURNAL_EVENT_TYPE.DUE_DATE_EXTENDED,
      extended.version,
      now,
    )
    await tx
      .insert(roomDueDateExtensions)
      .values({
        id: randomUUID(),
        roomId,
        roomLifecycleVersion: extended.version,
        previousDueAt: snapshot.dueAt!,
        newDueAt: requestedDueAt,
      })
      .run()
    return Result.ok(presentRoom(row))
  })
}

/**
 * Archival is irreversible: it stops new Rehearsals immediately and makes every
 * unfinished Rehearsal Archived in the same transaction.
 */
export async function archiveRoom(fastify: FastifyInstance, roomId: string) {
  const result = await runDatabaseResultTransaction(fastify.db, async (tx) => {
    const existingResult = await findRoom(tx, roomId)
    if (existingResult.isErr()) return existingResult
    const existing = existingResult.value
    const now = currentRehearsalLifecycleInstant()
    const archiveResult = archiveRehearsalRoom(
      toRehearsalRoomLifecycleSnapshot(existing),
      now,
    )
    if (archiveResult.isErr()) return archiveResult
    const archived = archiveResult.value
    const archivedRehearsalCountResult =
      await archiveRoomRehearsalLifecycleRecords(tx, existing, now)
    if (archivedRehearsalCountResult.isErr())
      return archivedRehearsalCountResult
    const archivedRehearsalCount = archivedRehearsalCountResult.value
    const row = await tx
      .update(rooms)
      .set({
        lifecycleState: archived.state,
        archivedAt: archived.archivedAt,
        lifecycleVersion: archived.version,
        updatedAt: now,
      })
      .where(eq(rooms.id, roomId))
      .returning()
      .get()
    await appendRoomLifecycleJournalEvent(
      tx,
      row,
      ROOM_LIFECYCLE_JOURNAL_EVENT_TYPE.ARCHIVED,
      archived.version,
      now,
    )
    return Result.ok({ ...presentRoom(row), archivedRehearsalCount })
  })
  if (result.isErr()) return result
  const roomRehearsals = await fastify.db
    .select({ id: rehearsals.id })
    .from(rehearsals)
    .where(eq(rehearsals.roomId, roomId))
    .all()
  await Promise.all(
    roomRehearsals.map((rehearsal) =>
      endRehearsalLiveSession(fastify, rehearsal.id, {
        deferFailedRoomClosure: true,
      }),
    ),
  )
  return result
}

export async function deleteRoom(
  fastify: FastifyInstance,
  roomId: string,
  confirmPermanentDataLoss: boolean,
) {
  return runDatabaseResultTransaction(fastify.db, async (tx) => {
    const existingResult = await findRoom(tx, roomId)
    if (existingResult.isErr()) return existingResult
    const existing = existingResult.value
    const hasRehearsalEvidence =
      (await tx
        .select({ id: rehearsals.id })
        .from(rehearsals)
        .where(eq(rehearsals.roomId, roomId))
        .get()) !== undefined
    const deletionResult = authorizeRehearsalRoomDeletion(
      roomId,
      toRehearsalRoomLifecycleSnapshot(existing),
      { confirmPermanentDataLoss, hasRehearsalEvidence },
    )
    if (deletionResult.isErr()) return deletionResult
    const deleted = await tx
      .delete(rooms)
      .where(eq(rooms.id, roomId))
      .returning()
      .get()
    if (!deleted) return Result.err(new RehearsalRoomNotFoundError({ roomId }))
    return Result.ok(presentRoom(deleted))
  })
}
