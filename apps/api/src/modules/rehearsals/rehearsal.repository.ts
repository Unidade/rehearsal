import { and, eq } from 'drizzle-orm'
import { Result } from 'better-result'
import type { FastifyInstance } from 'fastify'
import {
  activityResponses,
  rehearsals,
  roomActivities,
  roomExperienceConfigurations,
} from '../../db/domain.schema.js'
import {
  runDatabaseWriteTransaction,
  type AppDatabase,
  type AppDatabaseTransaction,
} from '../../db/database.js'
import {
  finalizeRehearsal,
  type RehearsalActiveConversationFinalizationConfirmationRequiredError,
  type RehearsalCannotBeFinalizedFromCurrentStateError,
  type RehearsalRequiredActivityResponsesMissingError,
} from './rehearsal-lifecycle.js'
import {
  commitRehearsalLifecycleTransition,
  currentRehearsalLifecycleInstant,
  loadSynchronizedRehearsalLifecycleRecord,
  type RehearsalLifecycleLoadError,
} from './rehearsal-lifecycle.repository.js'
import { RehearsalNotFoundError } from './rehearsal-error.js'

type RehearsalRow = typeof rehearsals.$inferSelect

type RehearsalFinalizationError =
  | RehearsalLifecycleLoadError
  | RehearsalNotFoundError
  | RehearsalCannotBeFinalizedFromCurrentStateError
  | RehearsalRequiredActivityResponsesMissingError
  | RehearsalActiveConversationFinalizationConfirmationRequiredError

async function listMissingRequiredRoomActivityIds(
  transaction: AppDatabaseTransaction,
  roomId: string,
  rehearsalId: string,
) {
  const requiredRoomActivities = await transaction
    .select({ id: roomActivities.id })
    .from(roomActivities)
    .where(
      and(eq(roomActivities.roomId, roomId), eq(roomActivities.required, true)),
    )
    .all()
  const answeredRoomActivityIds = new Set(
    (
      await transaction
        .select({ id: activityResponses.activityId })
        .from(activityResponses)
        .where(eq(activityResponses.rehearsalId, rehearsalId))
        .all()
    ).map((response) => response.id),
  )
  return requiredRoomActivities
    .map((roomActivity) => roomActivity.id)
    .filter((activityId) => !answeredRoomActivityIds.has(activityId))
}

export async function finalizePersistedRehearsal(
  database: AppDatabase,
  rehearsalId: string,
  studentId: string,
  command: { confirmConversationEnd: boolean },
) {
  // A plain transaction on purpose: a refused Finalize still commits the due
  // transition its synchronization wrote, exactly like an accepted one.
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
      const finalizationResult = finalizeRehearsal(
        record.snapshot,
        {
          missingRequiredRoomActivityIds:
            await listMissingRequiredRoomActivityIds(
              tx,
              record.roomId,
              rehearsalId,
            ),
          confirmConversationEnd: command.confirmConversationEnd,
        },
        now,
      )
      if (finalizationResult.isErr()) return finalizationResult
      const commitResult = await commitRehearsalLifecycleTransition(
        tx,
        record,
        finalizationResult.value,
        now,
      )
      if (commitResult.isErr()) return commitResult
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
