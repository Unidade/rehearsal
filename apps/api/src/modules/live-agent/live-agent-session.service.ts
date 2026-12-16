import {
  REHEARSAL_MESSAGE_PURPOSE,
  REHEARSAL_MESSAGE_RECORDING_SOURCE,
} from '@rehearsal/shared'
import type {
  LiveAgentAttachmentCommand,
  LiveAgentTranscriptAppendCommand,
  LiveAgentFailureReportCommand,
  LiveAgentRuntimeReportCommand,
} from '@rehearsal/shared/contracts/live-agent'
import { and, eq, isNull, ne } from 'drizzle-orm'
import { Result } from 'better-result'
import { randomUUID } from 'node:crypto'
import type { FastifyBaseLogger, FastifyInstance } from 'fastify'
import {
  LIVE_AGENT_ATTACHMENT_OUTCOME,
  OPERATIONAL_DURATION_METRIC,
  operationalMetrics,
  type LiveAgentAttachmentOutcome,
} from '../../shared/observability/operational-metrics.js'
import {
  liveAgentSessions,
  rehearsals,
  roomExperienceConfigurations,
  roomStakeholders,
} from '../../db/domain.schema.js'
import * as messageRepository from '../conversations/message.repository.js'
import {
  authorizeRehearsalCapability,
  REHEARSAL_CAPABILITY,
} from '../rehearsals/rehearsal-lifecycle.js'
import {
  buildRehearsalClockSnapshot,
  currentRehearsalLifecycleInstant,
} from '../rehearsals/rehearsal-lifecycle.repository.js'
import {
  getOpenRehearsal,
  getRehearsal,
  type RehearsalCommandAuthorizationError,
} from '../rehearsals/rehearsal.service.js'
import {
  buildLiveAgentStudentIdentity,
  LIVE_AGENT_SESSION_STATUS,
  type LiveAgentSessionGrant,
  type LiveAgentSessionStatus,
} from './live-agent-session.js'
import type { RehearsalLiveSessionRecord } from './live-agent-session.repository.js'
import {
  LiveAgentRoomConfigurationMissingError,
  LiveAgentSessionUnavailableError,
  type LiveAgentVoiceProfileUnknownError,
} from './live-agent-error.js'
import { REHEARSAL_LIFECYCLE_STATE } from '../rehearsals/rehearsal-lifecycle.js'

/**
 * Open the LiveKit conversation for a Rehearsal.
 *
 * `getOpenRehearsal` is the whole admission check, and it is the same one every
 * typed turn goes through: it refuses a Room that is not published, a Room that
 * has been archived, a Rehearsal outside its Conversing phase, and a Student who
 * does not own the Rehearsal. It runs for every caller before any existing Live
 * Session is considered, and again after the remote calls of provisioning, so
 * no caller can receive an attachment by naming another Student's Rehearsal
 * and no Rehearsal that left Conversing meanwhile gets one.
 *
 * The SQLite record is the only coordination. A request either claims the
 * Rehearsal's next Live Session transactionally and provisions it outside the
 * transaction, or waits a bounded time for the record that holds the claim.
 * Nothing is held in process memory, so concurrent API processes and a
 * restarted one behave the same.
 */
type RehearsalLiveAttachment = Awaited<
  ReturnType<typeof buildBrowserAttachment>
>

type RehearsalLiveAttachmentError =
  | LiveAgentVoiceProfileUnknownError
  | RehearsalCommandAuthorizationError
  | LiveAgentRoomConfigurationMissingError
  | LiveAgentSessionUnavailableError

/** A Student request waits this long for another request's provisioning or ending to settle. */
const LIVE_AGENT_SESSION_ACQUISITION_WAIT_MS = 10_000
const LIVE_AGENT_SESSION_ACQUISITION_POLL_INTERVAL_MS = 100

function buildBrowserAttachment(
  fastify: FastifyInstance,
  session: { id: string; liveKitRoomName: string },
  admission: RehearsalLiveAttachmentAdmission,
) {
  return fastify.liveAgentRoomGateway
    .mintStudentToken({
      liveKitRoomName: session.liveKitRoomName,
      participantIdentity: admission.participantIdentity,
      expiresInSeconds: admission.expiresInSeconds,
    })
    .then((token) => ({
      liveSessionId: session.id,
      url: fastify.liveAgentRoomGateway.getPublicUrl(),
      token,
      roomName: session.liveKitRoomName,
      participantIdentity: admission.participantIdentity,
    }))
}

type RehearsalLiveAttachmentAdmission = {
  rehearsalId: string
  roomId: string
  studentId: string
  participantIdentity: string
  expiresInSeconds: number
  /** What a new attempt would record; an existing attempt keeps its own. */
}

async function admitRehearsalLiveAttachment(
  fastify: FastifyInstance,
  rehearsalId: string,
  studentId: string,
): Promise<
  Result<RehearsalLiveAttachmentAdmission, RehearsalLiveAttachmentError>
> {
  const rehearsalRecordResult = await getOpenRehearsal(
    fastify,
    rehearsalId,
    studentId,
  )
  if (rehearsalRecordResult.isErr()) return rehearsalRecordResult
  const rehearsalRecord = rehearsalRecordResult.value
  const { rehearsal } = rehearsalRecord
  const configuration = await fastify.db
    .select()
    .from(roomExperienceConfigurations)
    .where(eq(roomExperienceConfigurations.roomId, rehearsal.roomId))
    .get()
  if (!configuration?.voiceEnabled)
    return Result.err(
      new LiveAgentRoomConfigurationMissingError({ roomId: rehearsal.roomId }),
    )
  return Result.ok({
    rehearsalId: rehearsal.id,
    roomId: rehearsal.roomId,
    studentId,
    participantIdentity: buildLiveAgentStudentIdentity(studentId),
    expiresInSeconds: Math.max(
      1,
      buildRehearsalClockSnapshot(
        rehearsalRecord,
        currentRehearsalLifecycleInstant(),
      ).remainingConversationSeconds,
    ),
  })
}

/** Ends the exact record if it is still in the observed status; reports whether this call ended it. */
async function endExactRehearsalLiveSession(
  fastify: FastifyInstance,
  session: RehearsalLiveSessionRecord,
  observedStatus: LiveAgentSessionStatus,
) {
  const ending = await fastify.liveAgentSessionRepository.beginEndingExact(
    session.id,
    observedStatus,
  )
  if (!ending) return false
  await fastify.liveAgentRoomGateway.closeRoom(ending.liveKitRoomName)
  await fastify.liveAgentSessionRepository.finishEnding(ending.id)
  return true
}

/**
 * The claimant created the room, possibly after a lifecycle command already
 * ended its claim and closed the then-missing room, so it closes the room
 * itself whenever it cannot activate the claim.
 */
async function abandonClaimedRehearsalLiveSession(
  fastify: FastifyInstance,
  claim: RehearsalLiveSessionRecord,
) {
  if (
    await endExactRehearsalLiveSession(
      fastify,
      claim,
      LIVE_AGENT_SESSION_STATUS.PROVISIONING,
    )
  )
    return
  await fastify.liveAgentRoomGateway.closeRoom(claim.liveKitRoomName)
}

async function provisionClaimedRehearsalLiveSession(
  fastify: FastifyInstance,
  claim: RehearsalLiveSessionRecord,
  liveAgentSessionToken: string,
  admission: RehearsalLiveAttachmentAdmission,
): Promise<
  Result<RehearsalLiveAttachment | null, RehearsalLiveAttachmentError>
> {
  let dispatchId: string
  try {
    dispatchId = await fastify.liveAgentRoomGateway.ensureRoomAndAgent({
      liveSessionId: claim.id,
      liveKitRoomName: claim.liveKitRoomName,
      rehearsalId: claim.rehearsalId,
      participantIdentity: admission.participantIdentity,
      liveAgentSessionToken,
    })
  } catch (cause) {
    await abandonClaimedRehearsalLiveSession(fastify, claim)
    return Result.err(
      new LiveAgentSessionUnavailableError({
        operation: 'open-session',
        cause,
      }),
    )
  }
  const readmission = await admitRehearsalLiveAttachment(
    fastify,
    admission.rehearsalId,
    admission.studentId,
  )
  if (readmission.isErr()) {
    await abandonClaimedRehearsalLiveSession(fastify, claim)
    return readmission
  }
  const active = await fastify.liveAgentSessionRepository.markActive(
    claim.id,
    dispatchId,
  )
  if (!active) {
    // Ended while provisioning; the next pass re-admits and reports why.
    await fastify.liveAgentRoomGateway.closeRoom(claim.liveKitRoomName)
    return Result.ok(null)
  }
  return Result.ok(
    await buildBrowserAttachment(fastify, active, readmission.value),
  )
}

/** One pass over the current record: an attachment, or `null` to wait and look again. */
async function advanceRehearsalLiveSessionAcquisition(
  fastify: FastifyInstance,
  admission: RehearsalLiveAttachmentAdmission,
): Promise<
  Result<RehearsalLiveAttachment | null, RehearsalLiveAttachmentError>
> {
  const repository = fastify.liveAgentSessionRepository
  const current = await repository.findCurrent(admission.rehearsalId)
  if (!current) {
    const claim = await repository.claimProvisioning({
      rehearsalId: admission.rehearsalId,
      roomId: admission.roomId,
      studentId: admission.studentId,
      liveKitRoomName: `rehearsal-live-${randomUUID()}`,
    })
    if (!claim.claimed) return Result.ok(null)
    return provisionClaimedRehearsalLiveSession(
      fastify,
      claim.record,
      claim.liveAgentSessionToken,
      admission,
    )
  }
  switch (current.status) {
    case LIVE_AGENT_SESSION_STATUS.ACTIVE: {
      // LiveKit deletes an empty room on its own, and an Agent whose worker
      // died leaves a room no job will rejoin: either way the attempt is over,
      // and the next pass records a new one that replays the transcript.
      const presence = await fastify.liveAgentRoomGateway.inspectRoom(
        current.liveKitRoomName,
      )
      if (
        !presence.roomExists ||
        (!presence.agentPresent &&
          repository.hasOutlivedAgentJoinGrace(current))
      ) {
        await endExactRehearsalLiveSession(
          fastify,
          current,
          LIVE_AGENT_SESSION_STATUS.ACTIVE,
        )
        return Result.ok(null)
      }
      const readmission = await admitRehearsalLiveAttachment(
        fastify,
        admission.rehearsalId,
        admission.studentId,
      )
      if (readmission.isErr()) return readmission
      const confirmed = await repository.findExact(current.id)
      if (
        confirmed?.status !== LIVE_AGENT_SESSION_STATUS.ACTIVE ||
        confirmed.revokedAt
      )
        return Result.ok(null)
      return Result.ok(
        await buildBrowserAttachment(fastify, confirmed, readmission.value),
      )
    }
    case LIVE_AGENT_SESSION_STATUS.PROVISIONING:
    case LIVE_AGENT_SESSION_STATUS.ENDING:
      if (repository.isAbandoned(current))
        await endExactRehearsalLiveSession(fastify, current, current.status)
      return Result.ok(null)
    case LIVE_AGENT_SESSION_STATUS.ENDED:
      return Result.ok(null)
  }
}

/**
 * A deliberate retry gives up on the attempt the browser was attached to. Only
 * that exact attempt is ended, and only while it is still the active one, so
 * a stale retry never ends an attempt another request already replaced.
 */
async function replaceRehearsalLiveSessionAttempt(
  fastify: FastifyInstance,
  admission: RehearsalLiveAttachmentAdmission,
  replaceLiveSessionId: string,
) {
  const current = await fastify.liveAgentSessionRepository.findCurrent(
    admission.rehearsalId,
  )
  if (
    current?.id !== replaceLiveSessionId ||
    current.status !== LIVE_AGENT_SESSION_STATUS.ACTIVE
  )
    return
  await endExactRehearsalLiveSession(
    fastify,
    current,
    LIVE_AGENT_SESSION_STATUS.ACTIVE,
  )
}

function liveAgentAttachmentOutcomeOf(
  result: Result<RehearsalLiveAttachment, RehearsalLiveAttachmentError>,
): LiveAgentAttachmentOutcome {
  if (result.isErr())
    return result.error instanceof LiveAgentSessionUnavailableError
      ? LIVE_AGENT_ATTACHMENT_OUTCOME.UNAVAILABLE
      : LIVE_AGENT_ATTACHMENT_OUTCOME.REFUSED
  return LIVE_AGENT_ATTACHMENT_OUTCOME.ATTACHED
}

/**
 * Attaches a browser to the Rehearsal's Live Session. Every call is timed by
 * outcome, including the bounded wait for another request's provisioning.
 */
export async function acquireRehearsalLiveAttachment(
  fastify: FastifyInstance,
  rehearsalId: string,
  studentId: string,
  command: LiveAgentAttachmentCommand = {},
  log: FastifyBaseLogger = fastify.log,
): Promise<Result<RehearsalLiveAttachment, RehearsalLiveAttachmentError>> {
  const startedAt = performance.now()
  const result = await acquireRehearsalLiveAttachmentUntilSettled(
    fastify,
    rehearsalId,
    studentId,
    command,
    log,
  )
  if (result.isOk()) {
    log.info({ rehearsalId, liveSessionId: result.value.liveSessionId, durationMs: performance.now() - startedAt }, 'live attachment issued')
  }
  operationalMetrics.recordDuration(
    OPERATIONAL_DURATION_METRIC.LIVE_AGENT_ATTACHMENT,
    { outcome: liveAgentAttachmentOutcomeOf(result) },
    performance.now() - startedAt,
  )
  return result
}

async function acquireRehearsalLiveAttachmentUntilSettled(
  fastify: FastifyInstance,
  rehearsalId: string,
  studentId: string,
  command: LiveAgentAttachmentCommand,
  log: FastifyBaseLogger,
): Promise<Result<RehearsalLiveAttachment, RehearsalLiveAttachmentError>> {
  const deadline = performance.now() + LIVE_AGENT_SESSION_ACQUISITION_WAIT_MS
  let replaceLiveSessionId = command.replaceLiveSessionId
  for (;;) {
    const admission = await admitRehearsalLiveAttachment(
      fastify,
      rehearsalId,
      studentId,
    )
    if (admission.isErr()) return admission
    const advanced = await Result.tryPromise({
      try: async () => {
        if (replaceLiveSessionId) {
          await replaceRehearsalLiveSessionAttempt(
            fastify,
            admission.value,
            replaceLiveSessionId,
          )
          replaceLiveSessionId = undefined
        }
        return advanceRehearsalLiveSessionAcquisition(fastify, admission.value)
      },
      catch: (cause) =>
        new LiveAgentSessionUnavailableError({
          operation: 'open-session',
          cause,
        }),
    })
    const step = advanced.andThen((stepResult) => stepResult)
    if (step.isErr()) {
      if (step.error instanceof LiveAgentSessionUnavailableError) {
        log.error(
          { rehearsalId },
          'could not open the live agent room',
        )
      }
      return step
    }
    if (step.value) return Result.ok(step.value)
    if (performance.now() >= deadline) {
      return Result.err(
        new LiveAgentSessionUnavailableError({
          operation: 'open-session',
          cause: new Error(
            'another request is still provisioning or ending the live session',
          ),
        }),
      )
    }
    await new Promise((resolve) =>
      setTimeout(resolve, LIVE_AGENT_SESSION_ACQUISITION_POLL_INTERVAL_MS),
    )
  }
}

/** Authoritative, idempotent termination invoked only by Rehearsal lifecycle commands. */
export async function endRehearsalLiveSession(
  fastify: FastifyInstance,
  rehearsalId: string,
  options: { deferFailedRoomClosure?: boolean } = {},
) {
  const session =
    await fastify.liveAgentSessionRepository.beginEndingCurrent(rehearsalId)
  if (!session) return { rehearsalId, stopped: true }
  const closure = await Result.tryPromise({
    try: () => fastify.liveAgentRoomGateway.closeRoom(session.liveKitRoomName),
    catch: (cause) =>
      new LiveAgentSessionUnavailableError({ operation: 'close-session', cause }),
  })
  if (closure.isErr()) {
    if (!options.deferFailedRoomClosure) throw closure.error.cause
    // The grant is already revoked. Keep ENDING durable so the reconciler
    // retries deletion without replaying the committed lifecycle command.
    fastify.log.warn(
      { rehearsalId, liveSessionId: session.id },
      'live room closure deferred to lifecycle reconciliation',
    )
    return { rehearsalId, stopped: false }
  }
  await fastify.liveAgentSessionRepository.finishEnding(session.id)
  return { rehearsalId, stopped: true }
}

export async function endUnavailableRehearsalLiveSessions(
  fastify: FastifyInstance,
) {
  const sessions = await fastify.db
    .select({ rehearsalId: liveAgentSessions.rehearsalId })
    .from(liveAgentSessions)
    .innerJoin(rehearsals, eq(rehearsals.id, liveAgentSessions.rehearsalId))
    .where(
      and(
        isNull(liveAgentSessions.endedAt),
        ne(rehearsals.lifecycleState, REHEARSAL_LIFECYCLE_STATE.CONVERSING),
      ),
    )
    .all()
  await Promise.all(
    sessions.map((session) =>
      endRehearsalLiveSession(fastify, session.rehearsalId, {
        deferFailedRoomClosure: true,
      }),
    ),
  )
  return sessions.length
}

/**
 * Finishes `provisioning` and `ending` records whose owner stopped making
 * progress, typically because its process died between the claim and the
 * remote calls. Each record is ended on its own so one failing room closure
 * leaves the others recovered.
 */
export async function endAbandonedRehearsalLiveSessions(
  fastify: FastifyInstance,
) {
  const abandoned = await fastify.liveAgentSessionRepository.listAbandoned()
  const outcomes = await Promise.allSettled(
    abandoned.map((session) =>
      endExactRehearsalLiveSession(fastify, session, session.status),
    ),
  )
  outcomes.forEach((outcome, index) => {
    if (outcome.status === 'rejected') {
      fastify.log.error(
        { liveSessionId: abandoned[index]?.id },
        'could not end an abandoned live session',
      )
    }
  })
  return abandoned.length
}

/**
 * Whether the Agent may still speak and still write turns.
 *
 * Re-read on the Agent's every call rather than cached: this is what makes the
 * Agent stop when the conversation timer runs out, when the Student finalizes,
 * when the Instructor archives the Room or the conversation window closes —
 * none of which the Agent can observe from inside LiveKit.
 */
async function readLiveAgentInteractionState(
  fastify: FastifyInstance,
  grant: LiveAgentSessionGrant,
) {
  const recordResult = await getRehearsal(
    fastify,
    grant.rehearsalId,
    grant.studentId,
  )
  if (recordResult.isErr()) return recordResult
  const record = recordResult.value
  const capabilityResult = authorizeRehearsalCapability(
    record.roomLifecycleState,
    record.snapshot.state,
    REHEARSAL_CAPABILITY.STAKEHOLDER_CONVERSATION,
  )
  return Result.ok({
    record,
    interactionOpen: capabilityResult.isOk(),
    lifecycleState: record.snapshot.state,
  })
}

/**
 * Everything the Agent needs to run the conversation, read from the domain
 * rather than passed through LiveKit metadata: the Instructor's Stakeholder
 * prompt, the configured voice, and the transcript so far.
 *
 * The transcript is returned in full so a reconnecting Agent resumes the same
 * conversation instead of starting a second one on top of it — the stored
 * `messages` rows are the record, and the Agent's in-memory chat context is
 * only ever a projection of them.
 */
export async function readLiveAgentSessionContext(
  fastify: FastifyInstance,
  grant: LiveAgentSessionGrant,
) {
  const interactionStateResult = await readLiveAgentInteractionState(
    fastify,
    grant,
  )
  if (interactionStateResult.isErr()) return interactionStateResult
  const { interactionOpen, lifecycleState } = interactionStateResult.value
  const configuration = await fastify.db
    .select()
    .from(roomStakeholders)
    .where(eq(roomStakeholders.roomId, grant.roomId))
    .get()
  if (!configuration)
    return Result.err(
      new LiveAgentRoomConfigurationMissingError({ roomId: grant.roomId }),
    )
  // The attempt's recorded setup, never the Room's current profile: a profile
  // edit or a reconnecting Agent must not change a running attempt.
  const setup = await fastify.liveAgentSessionRepository.findSetup(
    grant.liveSessionId,
  )
  if (!setup) {
    return Result.err(
      new LiveAgentSessionUnavailableError({
        operation: 'read-session-setup',
        cause: new Error(
          `live session ${grant.liveSessionId} has no recorded setup`,
        ),
      }),
    )
  }
  const transcript = await messageRepository.listRehearsalMessagesById(
    fastify,
    grant.rehearsalId,
  )

  return Result.ok({
    rehearsalId: grant.rehearsalId,
    interactionOpen,
    lifecycleState,
    stakeholder: {
      name: configuration.name,
      description: configuration.description,
      systemPrompt: configuration.systemPrompt,
      firstMessage: configuration.firstMessage,
    },
    liveSessionId: grant.liveSessionId,
    // The Agent builds every pipeline stage from exactly this and holds no
    // model ids of its own.
    setup,
    openingRecorded: transcript.some(
      (message) => message.purpose === REHEARSAL_MESSAGE_PURPOSE.OPENING,
    ),
    transcript: transcript.map((message) => ({
      sequence: message.sequence,
      role: message.role,
      content: message.content,
      createdAt: message.createdAt.toISOString(),
    })),
  })
}

/**
 * Persist one turn of the conversation.
 *
 * The Agent posts every turn as it is completed — the Student's final ASR
 * transcript and the Stakeholder's spoken reply alike — so the stored transcript
 * grows with the conversation instead of being uploaded at the end, where a
 * dropped connection or a killed worker would take the whole record with it.
 *
 * Speech-recognition text and model output are both untrusted input: they are
 * stored as Rehearsal messages and nothing else. The Rehearsal, Room, and
 * Student all come from the Session Token, never from the request body.
 */
export async function appendLiveAgentTranscriptMessage(
  fastify: FastifyInstance,
  grant: LiveAgentSessionGrant,
  turn: LiveAgentTranscriptAppendCommand,
) {
  const interactionStateResult = await readLiveAgentInteractionState(
    fastify,
    grant,
  )
  if (interactionStateResult.isErr()) return interactionStateResult
  const { interactionOpen, lifecycleState } = interactionStateResult.value
  // A turn that was already spoken before the phase closed is still part of what
  // happened, so it is recorded; `interactionOpen: false` in the response is
  // what tells the Agent to stop after it.
  const message = await messageRepository.appendRehearsalMessage(fastify, {
    rehearsalId: grant.rehearsalId,
    role: turn.role,
    content: turn.content,
    clientMessageId: turn.clientMessageId,
    modality: turn.modality,
    purpose: turn.purpose,
    recordingSource: REHEARSAL_MESSAGE_RECORDING_SOURCE.LIVE_AGENT,
    liveSessionId: grant.liveSessionId,
    agentEventId: turn.agentEventId,
  })
  if (message.isErr()) return message
  return Result.ok({
    sequence: message.value.sequence,
    interactionOpen,
    lifecycleState,
  })
}

/**
 * The Agent's terminal failure for its attempt. The failure is recorded
 * against the attempt's setup, then the attempt is ended and its room closed;
 * the Rehearsal and its Evidence are untouched, so a deliberate retry starts a
 * new attempt for the same conversation.
 */
export async function recordLiveAgentFailure(
  fastify: FastifyInstance,
  grant: LiveAgentSessionGrant,
  failure: LiveAgentFailureReportCommand,
) {
  const repository = fastify.liveAgentSessionRepository
  const recorded = await repository.recordFailure(grant.liveSessionId, failure)
  fastify.log.warn(
    {
      liveSessionId: grant.liveSessionId,
      rehearsalId: grant.rehearsalId,
      ...failure,
    },
    'live agent attempt failed',
  )
  const session = await repository.findExact(grant.liveSessionId)
  if (
    session &&
    !session.endedAt &&
    session.status !== LIVE_AGENT_SESSION_STATUS.ENDING
  ) {
    await endExactRehearsalLiveSession(fastify, session, session.status)
  }
  return Result.ok({ recorded })
}

export async function recordLiveAgentRuntime(
  fastify: FastifyInstance,
  grant: LiveAgentSessionGrant,
  report: LiveAgentRuntimeReportCommand,
) {
  return Result.ok({
    recorded: await fastify.liveAgentSessionRepository.recordAgentRuntime(
      grant.liveSessionId,
      report.packages,
    ),
  })
}
