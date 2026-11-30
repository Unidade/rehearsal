import { Result } from 'better-result'
import { and, asc, eq } from 'drizzle-orm'
import type { FastifyInstance } from 'fastify'
import { runDatabaseResultTransaction } from '../../db/database.js'
import {
  messages,
  rehearsals,
  rehearsalReviews,
  roomExperienceConfigurations,
  roomStakeholders,
  rooms,
} from '../../db/domain.schema.js'
import { listRoomActivityDefinitions } from '../activities/activity.repository.js'
import { listActivityResponsesForRehearsal } from '../activity-responses/activity-response.repository.js'
import { findRehearsalVisualAssets } from '../rehearsal-assets/rehearsal-asset.service.js'
import {
  buildRehearsalClockSnapshot,
  createReadyRehearsalLifecycleRecord,
  currentRehearsalLifecycleInstant,
  getRehearsalLifecycleRecordReadOnlyReason,
  loadSynchronizedRehearsalLifecycleRecordForStudent,
} from './rehearsal-lifecycle.repository.js'
import { resolveRehearsalInteractionAccess } from './rehearsal-lifecycle.js'
import { REHEARSAL_ROOM_LIFECYCLE_STATE } from '../rooms/room-lifecycle.js'
import {
  resolveRehearsalStudentFeedbackVisibility,
  presentRehearsalActivityResponseForStudent,
} from './rehearsal-student-feedback.js'
import {
  RehearsalEntryInvitationRequiredError,
  RehearsalEntryRoomUnavailableError,
} from './rehearsal-error.js'

export function enterRoom(
  fastify: FastifyInstance,
  studentId: string,
  key: string,
) {
  return runDatabaseResultTransaction(fastify.db, async (transaction) => {
    const existing = await transaction
      .select()
      .from(rehearsals)
      .where(and(eq(rehearsals.id, key), eq(rehearsals.studentId, studentId)))
      .get()
    const room = await transaction
      .select()
      .from(rooms)
      .where(
        existing
          ? eq(rooms.id, existing.roomId)
          : eq(rooms.invitationCode, key),
      )
      .get()
    if (!room) return Result.err(new RehearsalEntryRoomUnavailableError())
    const now = currentRehearsalLifecycleInstant()
    const loaded = await loadSynchronizedRehearsalLifecycleRecordForStudent(
      transaction,
      room.id,
      studentId,
      now,
    )
    if (loaded.isErr()) return loaded
    if (!loaded.value) {
      if (
        room.lifecycleState !== REHEARSAL_ROOM_LIFECYCLE_STATE.PUBLISHED ||
        (room.dueAt && now >= room.dueAt)
      )
        return Result.err(new RehearsalEntryRoomUnavailableError())
      if (room.invitationCode !== key)
        return Result.err(
          new RehearsalEntryInvitationRequiredError({ roomId: room.id }),
        )
    }
    const created = loaded.value
      ? Result.ok(loaded.value)
      : await createReadyRehearsalLifecycleRecord(
          transaction,
          room,
          studentId,
          now,
        )
    if (created.isErr()) return created
    const record = created.value
    const rehearsal = record.rehearsal
    const readOnlyReason = getRehearsalLifecycleRecordReadOnlyReason(record)
    const configuration = await transaction
      .select()
      .from(roomExperienceConfigurations)
      .where(eq(roomExperienceConfigurations.roomId, room.id))
      .get()
    const stakeholder = await transaction
      .select()
      .from(roomStakeholders)
      .where(eq(roomStakeholders.roomId, room.id))
      .get()
    const visuals = configuration
      ? await findRehearsalVisualAssets(
          transaction,
          configuration.avatarAssetVersionId,
          configuration.backgroundAssetVersionId,
        )
      : { avatar: null, background: null }
    const activities = await listRoomActivityDefinitions(transaction, room.id)
    const transcript = await transaction
      .select()
      .from(messages)
      .where(eq(messages.rehearsalId, rehearsal.id))
      .orderBy(asc(messages.sequence))
      .all()
    const studentFeedbackVisibility = resolveRehearsalStudentFeedbackVisibility(
      {
        roomAutomaticFeedbackVisible: configuration?.automaticFeedbackVisible,
        readOnlyReason,
      },
    )
    const responses = (
      await listActivityResponsesForRehearsal(
        transaction,
        room.id,
        rehearsal.id,
      )
    ).map((response) =>
      presentRehearsalActivityResponseForStudent(
        response,
        studentFeedbackVisibility,
      ),
    )
    const review = await transaction
      .select()
      .from(rehearsalReviews)
      .where(eq(rehearsalReviews.rehearsalId, rehearsal.id))
      .get()
    return Result.ok({
      room,
      rehearsal,
      configuration: configuration ?? null,
      stakeholder: stakeholder ?? null,
      ...visuals,
      activities,
      messages: transcript,
      activityResponses: responses,
      readOnlyReason,
      review:
        review && studentFeedbackVisibility.instructor
          ? {
              strengths: review.strengths,
              improvements: review.improvements,
              reviewedAt: review.reviewedAt.toISOString(),
              reviewerId: review.reviewerId,
            }
          : null,
      onboarding: {
        brief: {
          roomName: room.name,
          stakeholderName: stakeholder?.name ?? null,
          stakeholderDescription: stakeholder?.description ?? null,
          goals: activities.map((activity) => ({
            activityId: activity.id,
            title: activity.title,
            required: activity.required,
          })),
        },
        assets: {
          avatarModelPath: visuals.avatar?.modelPath ?? null,
          backgroundImagePath: visuals.background?.imagePath ?? null,
        },
        deviceReadiness: {
          voiceAvailable: configuration?.voiceEnabled === true,
        },
        clock: buildRehearsalClockSnapshot(record, now),
        interactionAccess: resolveRehearsalInteractionAccess(
          record.roomLifecycleState,
          record.snapshot,
        ),
      },
    })
  })
}
