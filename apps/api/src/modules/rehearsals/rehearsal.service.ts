import { Result } from 'better-result'
import { eq } from 'drizzle-orm'
import type { FastifyInstance } from 'fastify'
import type { RehearsalFinalizationCommand } from '@rehearsal/shared/contracts/rehearsal'
import {
  runDatabaseResultTransaction,
  runDatabaseWriteTransaction,
  type AppDatabaseTransaction,
} from '../../db/database.js'
import { roomExperienceConfigurations } from '../../db/domain.schema.js'
import * as activityResponseRepository from '../activity-responses/activity-response.repository.js'
import { endRehearsalLiveSession } from '../live-agent/live-agent-session.service.js'
import * as rehearsalRepository from './rehearsal.repository.js'
import {
  authorizeRehearsalCapability,
  REHEARSAL_CAPABILITY,
  type RehearsalCapability,
  type RehearsalCapabilityUnavailableInCurrentStateError,
  type RehearsalInteractionUnavailableError,
} from './rehearsal-lifecycle.js'
import {
  buildRehearsalClockSnapshot,
  currentRehearsalLifecycleInstant,
  getRehearsalLifecycleRecordReadOnlyReason,
  loadSynchronizedRehearsalLifecycleRecord,
  startPersistedRehearsal,
  type RehearsalLifecycleLoadError,
  type RehearsalLifecycleRecord,
} from './rehearsal-lifecycle.repository.js'
import type { RehearsalInitialInteractionMode } from './rehearsal-lifecycle.js'
import {
  resolveRehearsalStudentFeedbackVisibility,
  presentRehearsalActivityResponseForStudent,
} from './rehearsal-student-feedback.js'
import { RehearsalNotEnteredError } from './rehearsal-error.js'

/**
 * Every Student command reads its Rehearsal through here, so due transitions
 * are synchronized in the same transaction that authorizes the command.
 */
export async function getRehearsal(
  fastify: FastifyInstance,
  rehearsalId: string,
  studentId: string,
): Promise<
  Result<
    RehearsalLifecycleRecord,
    RehearsalNotEnteredError | RehearsalLifecycleLoadError
  >
> {
  const recordResult = await runDatabaseResultTransaction(fastify.db, (tx) =>
    loadSynchronizedRehearsalLifecycleRecord(
      tx,
      rehearsalId,
      studentId,
      currentRehearsalLifecycleInstant(),
    ),
  )
  return recordResult.andThen((record) =>
    record
      ? Result.ok(record)
      : Result.err(new RehearsalNotEnteredError({ rehearsalId })),
  )
}

/**
 * Reads the Rehearsal and authorizes one Student command against it: the phase
 * must still permit the capability.
 */
export type RehearsalCommandAuthorizationError =
  | RehearsalNotEnteredError
  | RehearsalLifecycleLoadError
  | RehearsalInteractionUnavailableError
  | RehearsalCapabilityUnavailableInCurrentStateError

export async function getRehearsalForCapability(
  fastify: FastifyInstance,
  rehearsalId: string,
  studentId: string,
  capability: RehearsalCapability,
): Promise<
  Result<RehearsalLifecycleRecord, RehearsalCommandAuthorizationError>
> {
  return runDatabaseWriteTransaction(fastify.db, (transaction) =>
    authorizeStudentRehearsalCommand(
      transaction,
      rehearsalId,
      studentId,
      capability,
    ),
  )
}

export async function authorizeStudentRehearsalCommand(
  transaction: AppDatabaseTransaction,
  rehearsalId: string,
  studentId: string,
  capability: RehearsalCapability,
): Promise<
  Result<RehearsalLifecycleRecord, RehearsalCommandAuthorizationError>
> {
  const recordResult = await loadSynchronizedRehearsalLifecycleRecord(
    transaction,
    rehearsalId,
    studentId,
    currentRehearsalLifecycleInstant(),
  )
  if (recordResult.isErr()) return recordResult
  const record = recordResult.value
  if (!record) return Result.err(new RehearsalNotEnteredError({ rehearsalId }))
  const capabilityResult = authorizeRehearsalCapability(
    record.roomLifecycleState,
    record.snapshot.state,
    capability,
  )
  if (capabilityResult.isErr()) return capabilityResult
  return Result.ok(record)
}

/** Stakeholder interaction closes the moment the conversation phase ends. */
export function getOpenRehearsal(
  fastify: FastifyInstance,
  rehearsalId: string,
  studentId: string,
) {
  return getRehearsalForCapability(
    fastify,
    rehearsalId,
    studentId,
    REHEARSAL_CAPABILITY.STAKEHOLDER_CONVERSATION,
  )
}

export async function listActivityResponses(
  fastify: FastifyInstance,
  rehearsalId: string,
  studentId: string,
) {
  const recordResult = await getRehearsal(fastify, rehearsalId, studentId)
  if (recordResult.isErr()) return recordResult
  const record = recordResult.value
  const { rehearsal } = record
  const configuration = await fastify.db
    .select()
    .from(roomExperienceConfigurations)
    .where(eq(roomExperienceConfigurations.roomId, rehearsal.roomId))
    .get()
  const rows =
    await activityResponseRepository.listActivityResponsesForRehearsal(
      fastify.db,
      rehearsal.roomId,
      rehearsal.id,
    )
  const studentFeedbackVisibility = resolveRehearsalStudentFeedbackVisibility({
    roomAutomaticFeedbackVisible: configuration?.automaticFeedbackVisible,
    readOnlyReason: getRehearsalLifecycleRecordReadOnlyReason(record),
  })
  return Result.ok(
    rows.map((row) =>
      presentRehearsalActivityResponseForStudent(
        row,
        studentFeedbackVisibility,
      ),
    ),
  )
}

/**
 * Finalize is the sole completion action and the only way answers reach the
 * server: it stores the submitted answers and completes the Rehearsal in one
 * transaction. From Conversing it needs the Student's explicit confirmation
 * that Stakeholder interaction ends now.
 */
export async function finalizeRehearsal(
  fastify: FastifyInstance,
  rehearsalId: string,
  studentId: string,
  command: RehearsalFinalizationCommand,
) {
  const finalizationResult =
    await rehearsalRepository.finalizePersistedRehearsal(
      fastify.db,
      rehearsalId,
      studentId,
      command,
    )
  if (finalizationResult.isErr()) return finalizationResult
  const result = finalizationResult.value
  // Finalize ends Stakeholder interaction, so the live voice session goes with
  // it. Doing this here rather than leaving it to the browser means a Rehearsal
  // finalized from another tab — or one the Student simply closed — cannot
  // leave an Agent running against a conversation that is over.
  await endRehearsalLiveSession(fastify, rehearsalId, {
    deferFailedRoomClosure: true,
  })
  return Result.ok({
    id: result.id,
    lifecycleState: result.lifecycleState,
    completedAt: result.completedAt?.toISOString() ?? null,
  })
}

export async function getRehearsalClock(
  fastify: FastifyInstance,
  rehearsalId: string,
  studentId: string,
) {
  return (await getRehearsal(fastify, rehearsalId, studentId)).map((record) =>
    buildRehearsalClockSnapshot(record, currentRehearsalLifecycleInstant()),
  )
}

export async function startRehearsalConversation(
  fastify: FastifyInstance,
  rehearsalId: string,
  studentId: string,
  command: {
    initialInteractionMode: RehearsalInitialInteractionMode
    expectedLifecycleVersion: number | null
  },
) {
  return startPersistedRehearsal(fastify, rehearsalId, studentId, command)
}
