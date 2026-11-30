import { randomBytes, randomUUID } from 'node:crypto'
import { Result, TaggedError } from 'better-result'
import { eq, sql } from 'drizzle-orm'
import type { FastifyInstance } from 'fastify'
import {
  ScenarioDraftSchema,
  type ScenarioDraft,
  type ScenarioDraftInput,
} from '@rehearsal/shared/contracts/scenario'
import {
  roomActivities,
  roomExperienceConfigurations,
  roomStakeholders,
  rooms,
  speechProfileVersions,
} from '../../db/domain.schema.js'
import {
  runDatabaseResultTransaction,
  type AppDatabaseTransaction,
} from '../../db/database.js'
import {
  listRoomActivityDefinitions,
  persistRoomActivityDefinition,
} from '../activities/activity.repository.js'
import {
  authorizeRehearsalAvatarAsset,
  authorizeRehearsalBackgroundAsset,
  findRehearsalVisualAssets,
} from '../rehearsal-assets/rehearsal-asset.service.js'
import { findStoredSpeechProfile } from '../rehearsal-assets/rehearsal-catalog.repository.js'
import { RehearsalRoomNotFoundError } from '../rooms/room-error.js'
import { authorizeRehearsalRoomDraftEdit } from '../rooms/room-lifecycle.js'

export const SCENARIO_ERROR_NAME = {
  DRAFT_NOT_FOUND: 'ScenarioDraftNotFoundError',
  ACTIVITY_ID_INVALID: 'ScenarioActivityIdentityInvalidError',
} as const
export class ScenarioDraftNotFoundError extends TaggedError(
  SCENARIO_ERROR_NAME.DRAFT_NOT_FOUND,
)<{ roomId: string }> {}
export class ScenarioActivityIdentityInvalidError extends TaggedError(
  SCENARIO_ERROR_NAME.ACTIVITY_ID_INVALID,
)<{ activityId: string }> {}

async function authorizeScenarioAssets(
  transaction: AppDatabaseTransaction,
  input: ScenarioDraft,
) {
  const assets = await findRehearsalVisualAssets(
    transaction,
    input.stakeholder.avatarAssetVersionId,
    input.stakeholder.backgroundAssetVersionId,
  )
  const avatar = authorizeRehearsalAvatarAsset(
    input.stakeholder.avatarAssetVersionId,
    assets.avatar,
  )
  if (avatar.isErr()) return avatar
  const background = authorizeRehearsalBackgroundAsset(
    input.stakeholder.backgroundAssetVersionId,
    assets.background,
  )
  if (background.isErr()) return background
  return findStoredSpeechProfile(transaction, input.stakeholder.speechProfileId)
}

async function persistScenarioExperience(
  transaction: AppDatabaseTransaction,
  roomId: string,
  input: ScenarioDraft,
  now: Date,
  speechProfileVersionId: string,
) {
  const stakeholder = {
    name: input.stakeholder.name,
    description: input.stakeholder.description,
    systemPrompt: input.stakeholder.systemPrompt,
    firstMessage: input.stakeholder.firstMessage,
    promptAuthoringSpecification:
      input.stakeholder.promptAuthoringSpecification,
    updatedAt: now,
  }
  await transaction
    .insert(roomStakeholders)
    .values({ roomId, ...stakeholder, createdAt: now })
    .onConflictDoUpdate({ target: roomStakeholders.roomId, set: stakeholder })
    .run()
  const experience = {
    avatarAssetVersionId: input.stakeholder.avatarAssetVersionId,
    backgroundAssetVersionId: input.stakeholder.backgroundAssetVersionId,
    speechProfileVersionId,
    voiceEnabled: input.stakeholder.voiceEnabled,
    automaticFeedbackVisible: input.stakeholder.automaticFeedbackVisible,
    updatedAt: now,
  }
  await transaction
    .insert(roomExperienceConfigurations)
    .values({ roomId, ...experience, createdAt: now })
    .onConflictDoUpdate({
      target: roomExperienceConfigurations.roomId,
      set: experience,
    })
    .run()
  const previous = await transaction
    .select()
    .from(roomActivities)
    .where(eq(roomActivities.roomId, roomId))
    .all()
  const retained = new Set(
    input.activities.flatMap((activity) => (activity.id ? [activity.id] : [])),
  )
  for (const activity of previous) {
    if (!retained.has(activity.id))
      await transaction
        .delete(roomActivities)
        .where(eq(roomActivities.id, activity.id))
        .run()
  }
  const offset =
    Math.max(0, ...previous.map((activity) => activity.position)) +
    input.activities.length +
    1
  await transaction
    .update(roomActivities)
    .set({ position: sql`${roomActivities.position} + ${offset}` })
    .where(eq(roomActivities.roomId, roomId))
    .run()
  for (const [position, definition] of input.activities.entries()) {
    if (definition.id) {
      const existing = await transaction
        .select()
        .from(roomActivities)
        .where(eq(roomActivities.id, definition.id))
        .get()
      if (existing && existing.roomId !== roomId)
        return Result.err(
          new ScenarioActivityIdentityInvalidError({
            activityId: definition.id,
          }),
        )
    }
    await persistRoomActivityDefinition(
      transaction,
      roomId,
      definition,
      position,
      now,
    )
  }
  return Result.ok(undefined)
}

export async function createScenario(
  fastify: FastifyInstance,
  instructorId: string,
  draft: ScenarioDraftInput,
) {
  const input = ScenarioDraftSchema.parse(draft)
  return runDatabaseResultTransaction(fastify.db, async (transaction) => {
    const assets = await authorizeScenarioAssets(transaction, input)
    if (assets.isErr()) return assets
    const now = new Date()
    const room = await transaction
      .insert(rooms)
      .values({
        id: randomUUID(),
        instructorId,
        name: input.name,
        invitationCode: createInvitationCode(),
        dueAt: input.dueAt === null ? null : new Date(input.dueAt),
        authoringTimezone: input.authoringTimezone,
        conversationDurationSeconds: input.conversationDurationSeconds,
        createdAt: now,
        updatedAt: now,
      })
      .returning()
      .get()
    const saved = await persistScenarioExperience(
      transaction,
      room.id,
      input,
      now,
      assets.value.versionId,
    )
    if (saved.isErr()) return saved
    return Result.ok({
      id: room.id,
      invitationCode: room.invitationCode,
      lifecycleState: room.lifecycleState,
    })
  })
}

export async function getScenarioDraft(
  fastify: FastifyInstance,
  roomId: string,
) {
  const source = await fastify.db
    .select({
      room: rooms,
      stakeholder: roomStakeholders,
      experience: roomExperienceConfigurations,
      speechProfileId: speechProfileVersions.profileId,
    })
    .from(rooms)
    .innerJoin(roomStakeholders, eq(roomStakeholders.roomId, rooms.id))
    .innerJoin(
      roomExperienceConfigurations,
      eq(roomExperienceConfigurations.roomId, rooms.id),
    )
    .innerJoin(
      speechProfileVersions,
      eq(
        speechProfileVersions.id,
        roomExperienceConfigurations.speechProfileVersionId,
      ),
    )
    .where(eq(rooms.id, roomId))
    .get()
  if (!source) return Result.err(new ScenarioDraftNotFoundError({ roomId }))
  const definitions = await listRoomActivityDefinitions(fastify.db, roomId)
  return Result.ok(
    ScenarioDraftSchema.parse({
      name: source.room.name,
      dueAt: source.room.dueAt?.toISOString() ?? null,
      authoringTimezone: source.room.authoringTimezone,
      conversationDurationSeconds: source.room.conversationDurationSeconds,
      stakeholder: {
        name: source.stakeholder.name,
        description: source.stakeholder.description,
        systemPrompt: source.stakeholder.systemPrompt,
        firstMessage: source.stakeholder.firstMessage,
        promptAuthoringSpecification:
          source.stakeholder.promptAuthoringSpecification,
        avatarAssetVersionId: source.experience.avatarAssetVersionId,
        backgroundAssetVersionId: source.experience.backgroundAssetVersionId,
        speechProfileId: source.speechProfileId,
        voiceEnabled: source.experience.voiceEnabled,
        automaticFeedbackVisible: source.experience.automaticFeedbackVisible,
      },
      activities: definitions.map((activity) => ({
        id: activity.id,
        title: activity.title,
        type: activity.type,
        required: activity.required,
        configuration: activity.configuration,
      })),
    }),
  )
}

export async function updateScenarioDraft(
  fastify: FastifyInstance,
  instructorId: string,
  roomId: string,
  draft: ScenarioDraftInput,
) {
  const input = ScenarioDraftSchema.parse(draft)
  return runDatabaseResultTransaction(fastify.db, async (transaction) => {
    const existing = await transaction
      .select()
      .from(rooms)
      .where(eq(rooms.id, roomId))
      .get()
    if (!existing) return Result.err(new RehearsalRoomNotFoundError({ roomId }))
    if (existing.instructorId !== instructorId)
      return Result.err(new RehearsalRoomNotFoundError({ roomId }))
    const edit = authorizeRehearsalRoomDraftEdit({
      state: existing.lifecycleState,
      dueAt: existing.dueAt,
      authoringTimezone: existing.authoringTimezone,
      conversationDurationSeconds: existing.conversationDurationSeconds,
      publishedAt: existing.publishedAt,
      archivedAt: existing.archivedAt,
      version: existing.lifecycleVersion,
    })
    if (edit.isErr()) return edit
    const assets = await authorizeScenarioAssets(transaction, input)
    if (assets.isErr()) return assets
    const now = new Date()
    const room = await transaction
      .update(rooms)
      .set({
        name: input.name,
        dueAt: input.dueAt === null ? null : new Date(input.dueAt),
        authoringTimezone: input.authoringTimezone,
        conversationDurationSeconds: input.conversationDurationSeconds,
        updatedAt: now,
      })
      .where(eq(rooms.id, roomId))
      .returning()
      .get()
    const saved = await persistScenarioExperience(
      transaction,
      roomId,
      input,
      now,
      assets.value.versionId,
    )
    if (saved.isErr()) return saved
    return Result.ok({
      id: room.id,
      invitationCode: room.invitationCode,
      lifecycleState: room.lifecycleState,
    })
  })
}

export async function duplicateRoom(
  fastify: FastifyInstance,
  instructorId: string,
  roomId: string,
) {
  const result = await getScenarioDraft(fastify, roomId)
  if (result.isErr()) return result
  const source = result.value
  return createScenario(fastify, instructorId, {
    ...source,
    name: `${source.name} (cópia)`,
    dueAt: null,
    activities: source.activities.map(
      ({ id: _id, ...definition }) => definition,
    ),
  })
}

const INVITATION_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
function createInvitationCode() {
  const code = [...randomBytes(8)]
    .map((byte) => INVITATION_ALPHABET[byte % INVITATION_ALPHABET.length])
    .join('')
  return `${code.slice(0, 4)}-${code.slice(4)}`
}
