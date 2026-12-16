import { eq } from 'drizzle-orm'
import { Result } from 'better-result'
import type { FastifyInstance } from 'fastify'
import type {
  RehearsalFinalizationAnswer,
  RehearsalFinalizationCommand,
} from '@rehearsal/shared/contracts/rehearsal'
import {
  rehearsals,
  roomExperienceConfigurations,
} from '../../db/domain.schema.js'
import {
  runDatabaseWriteTransaction,
  type AppDatabase,
} from '../../db/database.js'
import {
  activityHandler,
  type ActivityAnswerInvalidError,
  type ActivityResolution,
} from '../activities/activity-registry.js'
import { listRoomActivityDefinitions } from '../activities/activity.repository.js'
import { insertSubmittedActivityResponse } from '../activity-responses/activity-response.repository.js'
import {
  authorizeRehearsalCapability,
  finalizeRehearsal,
  isRehearsalFinalizationReplay,
  REHEARSAL_CAPABILITY,
  type RehearsalActiveConversationFinalizationConfirmationRequiredError,
  type RehearsalCannotBeFinalizedFromCurrentStateError,
  type RehearsalCapabilityUnavailableInCurrentStateError,
  type RehearsalInteractionUnavailableError,
  type RehearsalRequiredActivityResponsesMissingError,
} from './rehearsal-lifecycle.js'
import {
  commitRehearsalLifecycleTransition,
  currentRehearsalLifecycleInstant,
  loadSynchronizedRehearsalLifecycleRecord,
  type RehearsalLifecycleLoadError,
} from './rehearsal-lifecycle.repository.js'
import {
  RehearsalActivityNotFoundInRoomError,
  RehearsalFinalizationActivityResponseDuplicatedError,
  RehearsalNotFoundError,
} from './rehearsal-error.js'

type RehearsalRow = typeof rehearsals.$inferSelect
type RoomActivityDefinition = Awaited<
  ReturnType<typeof listRoomActivityDefinitions>
>[number]

type RehearsalFinalizationAnswerError =
  | RehearsalFinalizationActivityResponseDuplicatedError
  | RehearsalActivityNotFoundInRoomError
  | ActivityAnswerInvalidError

type RehearsalFinalizationError =
  | RehearsalLifecycleLoadError
  | RehearsalNotFoundError
  | RehearsalCannotBeFinalizedFromCurrentStateError
  | RehearsalRequiredActivityResponsesMissingError
  | RehearsalActiveConversationFinalizationConfirmationRequiredError
  | RehearsalInteractionUnavailableError
  | RehearsalCapabilityUnavailableInCurrentStateError
  | RehearsalFinalizationAnswerError

/** Required Room Activities the submitted batch leaves unanswered. */
function listRehearsalFinalizationMissingRequiredActivityIds(
  roomActivityDefinitions: RoomActivityDefinition[],
  answers: RehearsalFinalizationAnswer[],
) {
  const answeredActivityIds = new Set(answers.map(({ activityId }) => activityId))
  return roomActivityDefinitions
    .filter(({ id, required }) => required && !answeredActivityIds.has(id))
    .map(({ id }) => id)
}

/**
 * Validates the whole batch before anything is written: one answer per
 * Activity, every Activity in the Room, and every answer accepted by its
 * Activity, which also yields the automatic assessment to store.
 */
function resolveRehearsalFinalizationAnswers(
  roomId: string,
  roomActivityDefinitions: RoomActivityDefinition[],
  answers: RehearsalFinalizationAnswer[],
): Result<
  Array<RehearsalFinalizationAnswer & { resolution: ActivityResolution }>,
  RehearsalFinalizationAnswerError
> {
  const seenActivityIds = new Set<string>()
  const duplicatedActivityIds = new Set<string>()
  for (const { activityId } of answers) {
    if (seenActivityIds.has(activityId)) duplicatedActivityIds.add(activityId)
    seenActivityIds.add(activityId)
  }
  if (duplicatedActivityIds.size > 0)
    return Result.err(
      new RehearsalFinalizationActivityResponseDuplicatedError({
        activityIds: [...duplicatedActivityIds],
      }),
    )
  const resolvedAnswers: Array<
    RehearsalFinalizationAnswer & { resolution: ActivityResolution }
  > = []
  for (const { activityId, answer } of answers) {
    const activity = roomActivityDefinitions.find(({ id }) => id === activityId)
    if (!activity)
      return Result.err(
        new RehearsalActivityNotFoundInRoomError({ activityId, roomId }),
      )
    const resolved = activityHandler(activity.type).resolve(
      activity.configuration,
      answer,
    )
    if (resolved.isErr()) return Result.err(resolved.error)
    resolvedAnswers.push({ activityId, ...resolved.value })
  }
  return Result.ok(resolvedAnswers)
}

/**
 * Finalize stores the submitted answers and completes the Rehearsal in one
 * transaction. Every refusal is decided before the first answer is written, so
 * a refused Finalize stores no answer yet still commits the due transition its
 * synchronization wrote. Repeating it on a Completed Rehearsal replays the
 * completion without writing.
 */
export async function finalizePersistedRehearsal(
  database: AppDatabase,
  rehearsalId: string,
  studentId: string,
  command: RehearsalFinalizationCommand,
): Promise<Result<RehearsalRow, RehearsalFinalizationError>> {
  return runDatabaseWriteTransaction(
    database,
    async (tx): Promise<Result<RehearsalRow, RehearsalFinalizationError>> => {
      const now = currentRehearsalLifecycleInstant()
      const recordResult = await loadSynchronizedRehearsalLifecycleRecord(
        tx,
        rehearsalId,
        studentId,
        now,
      )
      if (recordResult.isErr()) return recordResult
      const record = recordResult.value
      if (!record)
        return Result.err(new RehearsalNotFoundError({ rehearsalId }))
      if (isRehearsalFinalizationReplay(record.snapshot, now))
        return Result.ok(record.rehearsal)
      const roomActivityDefinitions = await listRoomActivityDefinitions(
        tx,
        record.roomId,
      )
      const finalizationResult = finalizeRehearsal(
        record.snapshot,
        {
          missingRequiredRoomActivityIds:
            listRehearsalFinalizationMissingRequiredActivityIds(
              roomActivityDefinitions,
              command.answers,
            ),
          confirmConversationEnd: command.confirmConversationEnd,
        },
        now,
      )
      if (finalizationResult.isErr()) return finalizationResult
      const authorization = authorizeRehearsalCapability(
        record.roomLifecycleState,
        record.snapshot.state,
        REHEARSAL_CAPABILITY.ACTIVITY_RESPONSE,
      )
      if (authorization.isErr()) return Result.err(authorization.error)
      const resolvedAnswers = resolveRehearsalFinalizationAnswers(
        record.roomId,
        roomActivityDefinitions,
        command.answers,
      )
      if (resolvedAnswers.isErr()) return Result.err(resolvedAnswers.error)

      for (const resolvedAnswer of resolvedAnswers.value)
        await insertSubmittedActivityResponse(tx, {
          ...resolvedAnswer,
          rehearsalId: record.rehearsalId,
          now,
        })
      const commitResult = await commitRehearsalLifecycleTransition(
        tx,
        record,
        finalizationResult.value,
        now,
      )
      // This transaction read the lifecycle version it commits against, so a
      // conflict here breaks an invariant. Throwing rolls back the answers
      // with the rest of the transaction instead of storing them without the
      // completion.
      if (commitResult.isErr()) throw commitResult.error
      return Result.ok(commitResult.value.rehearsal)
    },
  )
}

export async function selectRoomConfiguration(
  fastify: FastifyInstance,
  roomId: string,
) {
  const row = await fastify.db
    .select()
    .from(roomExperienceConfigurations)
    .where(eq(roomExperienceConfigurations.roomId, roomId))
    .get()
  if (!row) return null
  return row
}
