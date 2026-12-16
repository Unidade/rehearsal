import { Result, TaggedError } from 'better-result'
import type { RehearsalInteractionAccess } from '@rehearsal/shared/contracts/rehearsal'
import {
  REHEARSAL_CAPABILITY,
  REHEARSAL_LIFECYCLE_JOURNAL_EVENT_TYPE,
  REHEARSAL_LIFECYCLE_STATE,
  REHEARSAL_READ_ONLY_REASON,
  REHEARSAL_INITIAL_INTERACTION_MODE,
  type RehearsalCapability,
  type RehearsalInitialInteractionMode,
  type RehearsalLifecycleJournalEventType,
  type RehearsalLifecycleState,
  type RehearsalReadOnlyReason,
} from '@rehearsal/shared'
import {
  REHEARSAL_ROOM_LIFECYCLE_STATE,
  type RehearsalRoomLifecycleState,
} from '../rooms/room-lifecycle.js'

export {
  REHEARSAL_CAPABILITY,
  REHEARSAL_LIFECYCLE_JOURNAL_EVENT_TYPE,
  REHEARSAL_LIFECYCLE_STATE,
  REHEARSAL_READ_ONLY_REASON,
  REHEARSAL_INITIAL_INTERACTION_MODE,
}
export const REHEARSAL_LIFECYCLE_ERROR_NAME = {
  CANNOT_BE_STARTED_FROM_CURRENT_STATE:
    'RehearsalCannotBeStartedFromCurrentStateError',
  CANNOT_BE_FINALIZED_FROM_CURRENT_STATE:
    'RehearsalCannotBeFinalizedFromCurrentStateError',
  REQUIRED_ACTIVITY_RESPONSES_MISSING:
    'RehearsalRequiredActivityResponsesMissingError',
  ACTIVE_CONVERSATION_FINALIZATION_CONFIRMATION_REQUIRED:
    'RehearsalActiveConversationFinalizationConfirmationRequiredError',
  LIFECYCLE_VERSION_CONFLICT: 'RehearsalLifecycleVersionConflictError',
  INTERACTION_UNAVAILABLE: 'RehearsalInteractionUnavailableError',
  CAPABILITY_UNAVAILABLE_IN_CURRENT_STATE:
    'RehearsalCapabilityUnavailableInCurrentStateError',
  LIFECYCLE_SNAPSHOT_CORRUPTED: 'RehearsalLifecycleSnapshotCorruptedError',
  STUDENT_CONVERSATION_ALREADY_ACTIVE:
    'RehearsalStudentConversationAlreadyActiveError',
} as const

/**
 * What a Rehearsal permits right now. Conversing allows both; Completing keeps
 * Activity submission available after Stakeholder interaction closes; every
 * terminal state is read-only.
 */
const REHEARSAL_CAPABILITY_STATES = {
  [REHEARSAL_CAPABILITY.STAKEHOLDER_CONVERSATION]: [
    REHEARSAL_LIFECYCLE_STATE.CONVERSING,
  ],
  [REHEARSAL_CAPABILITY.ACTIVITY_RESPONSE]: [
    REHEARSAL_LIFECYCLE_STATE.CONVERSING,
    REHEARSAL_LIFECYCLE_STATE.COMPLETING,
  ],
} satisfies Record<RehearsalCapability, ReadonlyArray<RehearsalLifecycleState>>
export type {
  RehearsalCapability,
  RehearsalLifecycleJournalEventType,
  RehearsalLifecycleState,
  RehearsalReadOnlyReason,
  RehearsalInitialInteractionMode,
}

export type RehearsalLifecycleSnapshot = {
  state: RehearsalLifecycleState
  roomDueAt: Date
  conversationDurationSeconds: number
  readyAt: Date
  startedAt: Date | null
  conversationEndedAt: Date | null
  completedAt: Date | null
  expiredAt: Date | null
  archivedAt: Date | null
  initialInteractionMode: RehearsalInitialInteractionMode | null
  version: number
}

export class RehearsalCannotBeStartedFromCurrentStateError extends TaggedError(
  REHEARSAL_LIFECYCLE_ERROR_NAME.CANNOT_BE_STARTED_FROM_CURRENT_STATE,
)<{ currentState: RehearsalLifecycleState }> {}
export class RehearsalCannotBeFinalizedFromCurrentStateError extends TaggedError(
  REHEARSAL_LIFECYCLE_ERROR_NAME.CANNOT_BE_FINALIZED_FROM_CURRENT_STATE,
)<{ currentState: RehearsalLifecycleState }> {}
export class RehearsalRequiredActivityResponsesMissingError extends TaggedError(
  REHEARSAL_LIFECYCLE_ERROR_NAME.REQUIRED_ACTIVITY_RESPONSES_MISSING,
)<{ missingActivityIds: string[] }> {}
export class RehearsalActiveConversationFinalizationConfirmationRequiredError extends TaggedError(
  REHEARSAL_LIFECYCLE_ERROR_NAME.ACTIVE_CONVERSATION_FINALIZATION_CONFIRMATION_REQUIRED,
)<{ confirmationRequired: true }> {}
export class RehearsalLifecycleVersionConflictError extends TaggedError(
  REHEARSAL_LIFECYCLE_ERROR_NAME.LIFECYCLE_VERSION_CONFLICT,
)<{
  rehearsalId: string
  expectedVersion: number
}> {}
export class RehearsalInteractionUnavailableError extends TaggedError(
  REHEARSAL_LIFECYCLE_ERROR_NAME.INTERACTION_UNAVAILABLE,
)<{
  reason: Exclude<RehearsalReadOnlyReason, null>
}> {}

export class RehearsalCapabilityUnavailableInCurrentStateError extends TaggedError(
  REHEARSAL_LIFECYCLE_ERROR_NAME.CAPABILITY_UNAVAILABLE_IN_CURRENT_STATE,
)<{
  capability: RehearsalCapability
  currentState: RehearsalLifecycleState
}> {}

/** Start would open a second conversation while another of the Student's Rehearsals is Conversing. */
export class RehearsalStudentConversationAlreadyActiveError extends TaggedError(
  REHEARSAL_LIFECYCLE_ERROR_NAME.STUDENT_CONVERSATION_ALREADY_ACTIVE,
)<{
  activeRehearsalId: string
}> {}

/** Another Rehearsal of the same Student, as Start weighs it. */
export type RehearsalStudentConversationCandidate = {
  rehearsalId: string
  snapshot: RehearsalLifecycleSnapshot
}

export class RehearsalLifecycleInvariantViolationError extends Error {
  constructor(
    readonly lifecycleState: RehearsalLifecycleState,
    readonly violatedInvariant: string,
  ) {
    super(`Invalid ${lifecycleState} Rehearsal snapshot: ${violatedInvariant}`)
    this.name = 'RehearsalLifecycleInvariantViolationError'
  }
}

/**
 * A persisted Rehearsal that no longer satisfies its own lifecycle invariants.
 * Every transition and every capability answer is derived from the snapshot, so
 * the domain cannot decide anything about such a record: it is refused at the
 * entry seam rather than projected into a Room the Student cannot use.
 *
 * It carries the Room's identity because the only recovery is human — the
 * Student reports the Room code to the Instructor.
 */
export class RehearsalLifecycleSnapshotCorruptedError extends TaggedError(
  REHEARSAL_LIFECYCLE_ERROR_NAME.LIFECYCLE_SNAPSHOT_CORRUPTED,
)<{
  rehearsalId: string
  roomId: string
  roomName: string
  roomInvitationCode: string
  currentState: RehearsalLifecycleState
  violatedInvariant: string
}> {}

export function assertRehearsalLifecycleSnapshotIsValid(
  rehearsal: RehearsalLifecycleSnapshot,
): void {
  if (
    !Number.isInteger(rehearsal.conversationDurationSeconds) ||
    rehearsal.conversationDurationSeconds <= 0
  ) {
    throw new RehearsalLifecycleInvariantViolationError(
      rehearsal.state,
      'conversation duration must be a positive integer',
    )
  }
  if (!Number.isInteger(rehearsal.version) || rehearsal.version < 0) {
    throw new RehearsalLifecycleInvariantViolationError(
      rehearsal.state,
      'version must be a nonnegative integer',
    )
  }
  const requireTimestamp = (value: Date | null, field: string) => {
    if (value === null || Number.isNaN(value.getTime()))
      throw new RehearsalLifecycleInvariantViolationError(
        rehearsal.state,
        `${field} is required`,
      )
  }
  const forbidTimestamp = (value: Date | null, field: string) => {
    if (value !== null)
      throw new RehearsalLifecycleInvariantViolationError(
        rehearsal.state,
        `${field} must be null`,
      )
  }
  requireTimestamp(rehearsal.readyAt, 'readyAt')
  requireTimestamp(rehearsal.roomDueAt, 'roomDueAt')
  switch (rehearsal.state) {
    case REHEARSAL_LIFECYCLE_STATE.READY:
      forbidTimestamp(rehearsal.startedAt, 'startedAt')
      forbidTimestamp(rehearsal.conversationEndedAt, 'conversationEndedAt')
      forbidTimestamp(rehearsal.completedAt, 'completedAt')
      forbidTimestamp(rehearsal.expiredAt, 'expiredAt')
      forbidTimestamp(rehearsal.archivedAt, 'archivedAt')
      break
    case REHEARSAL_LIFECYCLE_STATE.CONVERSING:
      requireTimestamp(rehearsal.startedAt, 'startedAt')
      forbidTimestamp(rehearsal.conversationEndedAt, 'conversationEndedAt')
      forbidTimestamp(rehearsal.completedAt, 'completedAt')
      forbidTimestamp(rehearsal.expiredAt, 'expiredAt')
      forbidTimestamp(rehearsal.archivedAt, 'archivedAt')
      break
    case REHEARSAL_LIFECYCLE_STATE.COMPLETING:
      requireTimestamp(rehearsal.startedAt, 'startedAt')
      requireTimestamp(rehearsal.conversationEndedAt, 'conversationEndedAt')
      forbidTimestamp(rehearsal.completedAt, 'completedAt')
      forbidTimestamp(rehearsal.expiredAt, 'expiredAt')
      forbidTimestamp(rehearsal.archivedAt, 'archivedAt')
      break
    case REHEARSAL_LIFECYCLE_STATE.COMPLETED:
      requireTimestamp(rehearsal.startedAt, 'startedAt')
      requireTimestamp(rehearsal.conversationEndedAt, 'conversationEndedAt')
      requireTimestamp(rehearsal.completedAt, 'completedAt')
      forbidTimestamp(rehearsal.expiredAt, 'expiredAt')
      forbidTimestamp(rehearsal.archivedAt, 'archivedAt')
      break
    case REHEARSAL_LIFECYCLE_STATE.EXPIRED:
      requireTimestamp(rehearsal.expiredAt, 'expiredAt')
      forbidTimestamp(rehearsal.completedAt, 'completedAt')
      forbidTimestamp(rehearsal.archivedAt, 'archivedAt')
      break
    case REHEARSAL_LIFECYCLE_STATE.ARCHIVED:
      requireTimestamp(rehearsal.archivedAt, 'archivedAt')
      forbidTimestamp(rehearsal.completedAt, 'completedAt')
      forbidTimestamp(rehearsal.expiredAt, 'expiredAt')
      break
  }
}

export function getRehearsalEffectiveConversationEnd(
  rehearsal: RehearsalLifecycleSnapshot,
) {
  assertRehearsalLifecycleSnapshotIsValid(rehearsal)
  if (rehearsal.startedAt === null) return null
  return new Date(
    Math.min(
      rehearsal.startedAt.getTime() +
        rehearsal.conversationDurationSeconds * 1_000,
      rehearsal.roomDueAt.getTime(),
    ),
  )
}

/**
 * The latest instant this conversation could still be open. The effective end
 * is capped by the Room due date, and a due-date extension can move it up to,
 * never past, `startedAt + conversationDuration`; the duration itself is
 * immutable once the Room is published.
 */
export function getRehearsalConversationEndUpperBound(
  rehearsal: RehearsalLifecycleSnapshot,
) {
  assertRehearsalLifecycleSnapshotIsValid(rehearsal)
  if (rehearsal.startedAt === null) return null
  return new Date(
    rehearsal.startedAt.getTime() + rehearsal.conversationDurationSeconds * 1_000,
  )
}

export function getRehearsalReadOnlyReason(
  roomState: RehearsalRoomLifecycleState,
  rehearsalState: RehearsalLifecycleState,
): RehearsalReadOnlyReason {
  if (
    roomState === REHEARSAL_ROOM_LIFECYCLE_STATE.ARCHIVED ||
    rehearsalState === REHEARSAL_LIFECYCLE_STATE.ARCHIVED
  )
    return REHEARSAL_READ_ONLY_REASON.ARCHIVED
  if (rehearsalState === REHEARSAL_LIFECYCLE_STATE.COMPLETED)
    return REHEARSAL_READ_ONLY_REASON.COMPLETED
  if (rehearsalState === REHEARSAL_LIFECYCLE_STATE.EXPIRED)
    return REHEARSAL_READ_ONLY_REASON.EXPIRED
  return null
}

export function authorizeRehearsalInteractionAvailability(
  roomState: RehearsalRoomLifecycleState,
  rehearsalState: RehearsalLifecycleState,
) {
  const reason = getRehearsalReadOnlyReason(roomState, rehearsalState)
  return reason === null
    ? Result.ok()
    : Result.err(new RehearsalInteractionUnavailableError({ reason }))
}

/**
 * The single authorization seam for Student commands: it rejects read-only
 * Rehearsals first, then whether this phase still permits the capability.
 */
export function authorizeRehearsalCapability(
  roomState: RehearsalRoomLifecycleState,
  rehearsalState: RehearsalLifecycleState,
  capability: RehearsalCapability,
) {
  const availabilityResult = authorizeRehearsalInteractionAvailability(
    roomState,
    rehearsalState,
  )
  if (availabilityResult.isErr()) return availabilityResult
  return REHEARSAL_CAPABILITY_STATES[capability].some(
    (allowedState) => allowedState === rehearsalState,
  )
    ? Result.ok()
    : Result.err(
        new RehearsalCapabilityUnavailableInCurrentStateError({
          capability,
          currentState: rehearsalState,
        }),
      )
}

export function synchronizeRehearsalLifecycle(
  rehearsal: RehearsalLifecycleSnapshot,
  now: Date,
) {
  assertRehearsalLifecycleSnapshotIsValid(rehearsal)
  if (
    [
      REHEARSAL_LIFECYCLE_STATE.COMPLETED,
      REHEARSAL_LIFECYCLE_STATE.EXPIRED,
      REHEARSAL_LIFECYCLE_STATE.ARCHIVED,
    ].includes(rehearsal.state as never)
  )
    return rehearsal
  if (now.getTime() >= rehearsal.roomDueAt.getTime()) {
    return {
      ...rehearsal,
      state: REHEARSAL_LIFECYCLE_STATE.EXPIRED,
      expiredAt: rehearsal.roomDueAt,
      version: rehearsal.version + 1,
    }
  }
  const conversationEnd = getRehearsalEffectiveConversationEnd(rehearsal)
  if (
    rehearsal.state === REHEARSAL_LIFECYCLE_STATE.CONVERSING &&
    conversationEnd &&
    now.getTime() >= conversationEnd.getTime()
  ) {
    return {
      ...rehearsal,
      state: REHEARSAL_LIFECYCLE_STATE.COMPLETING,
      conversationEndedAt: conversationEnd,
      version: rehearsal.version + 1,
    }
  }
  return rehearsal
}

/**
 * Start is idempotent once the Rehearsal has entered the conversation phase,
 * so a reconnecting device resumes the same conversation and clock.
 *
 * A Student converses in at most one Rehearsal at a time, across Rooms and
 * devices: a new conversation is refused while any of `otherStudentRehearsals`
 * is still Conversing at `now`. Ready Rehearsals have consumed no time, and a
 * conversation whose clock elapsed is Completing, so neither holds the Student.
 */
export function startRehearsal(
  rehearsal: RehearsalLifecycleSnapshot,
  command: { initialInteractionMode: RehearsalInitialInteractionMode },
  now: Date,
  otherStudentRehearsals: readonly RehearsalStudentConversationCandidate[],
) {
  const synchronized = synchronizeRehearsalLifecycle(rehearsal, now)
  if (
    synchronized.state === REHEARSAL_LIFECYCLE_STATE.CONVERSING &&
    synchronized.startedAt !== null
  ) {
    return Result.ok(synchronized)
  }
  if (synchronized.state !== REHEARSAL_LIFECYCLE_STATE.READY)
    return Result.err(
      new RehearsalCannotBeStartedFromCurrentStateError({
        currentState: synchronized.state,
      }),
    )
  const activeConversation = otherStudentRehearsals.find(
    (candidate) =>
      synchronizeRehearsalLifecycle(candidate.snapshot, now).state ===
      REHEARSAL_LIFECYCLE_STATE.CONVERSING,
  )
  if (activeConversation)
    return Result.err(
      new RehearsalStudentConversationAlreadyActiveError({
        activeRehearsalId: activeConversation.rehearsalId,
      }),
    )
  return Result.ok<RehearsalLifecycleSnapshot>({
    ...synchronized,
    state: REHEARSAL_LIFECYCLE_STATE.CONVERSING,
    startedAt: now,
    initialInteractionMode: command.initialInteractionMode,
    version: synchronized.version + 1,
  })
}

/** Ready, Conversing, and Completing are the states still open to commands. */
export function isUnfinishedRehearsalState(state: RehearsalLifecycleState) {
  return [
    REHEARSAL_LIFECYCLE_STATE.READY,
    REHEARSAL_LIFECYCLE_STATE.CONVERSING,
    REHEARSAL_LIFECYCLE_STATE.COMPLETING,
  ].some((unfinishedState) => unfinishedState === state)
}

export function resolveRehearsalInteractionAccess(
  roomState: RehearsalRoomLifecycleState,
  rehearsal: RehearsalLifecycleSnapshot,
): RehearsalInteractionAccess {
  const rehearsalIsReadOnly =
    getRehearsalReadOnlyReason(roomState, rehearsal.state) !== null
  return {
    stakeholderConversationAllowed:
      !rehearsalIsReadOnly &&
      authorizeRehearsalCapability(
        roomState,
        rehearsal.state,
        REHEARSAL_CAPABILITY.STAKEHOLDER_CONVERSATION,
      ).isOk(),
    activityResponseEditingAllowed:
      !rehearsalIsReadOnly &&
      authorizeRehearsalCapability(
        roomState,
        rehearsal.state,
        REHEARSAL_CAPABILITY.ACTIVITY_RESPONSE,
      ).isOk(),
    finalizationRequiresConversationEndConfirmation:
      !rehearsalIsReadOnly &&
      rehearsal.state === REHEARSAL_LIFECYCLE_STATE.CONVERSING,
    rehearsalStartAllowed:
      !rehearsalIsReadOnly &&
      rehearsal.state === REHEARSAL_LIFECYCLE_STATE.READY,
  }
}

/**
 * Finalize repeated after the Rehearsal completed replays the completion and
 * writes nothing, so the answers it carries are not saved again.
 */
export function isRehearsalFinalizationReplay(
  rehearsal: RehearsalLifecycleSnapshot,
  now: Date,
) {
  return (
    synchronizeRehearsalLifecycle(rehearsal, now).state ===
    REHEARSAL_LIFECYCLE_STATE.COMPLETED
  )
}

export function finalizeRehearsal(
  rehearsal: RehearsalLifecycleSnapshot,
  command: {
    missingRequiredRoomActivityIds: string[]
    confirmConversationEnd: boolean
  },
  now: Date,
) {
  const synchronized = synchronizeRehearsalLifecycle(rehearsal, now)
  if (synchronized.state === REHEARSAL_LIFECYCLE_STATE.COMPLETED)
    return Result.ok(synchronized)
  if (
    ![
      REHEARSAL_LIFECYCLE_STATE.CONVERSING,
      REHEARSAL_LIFECYCLE_STATE.COMPLETING,
    ].includes(synchronized.state as never)
  )
    return Result.err(
      new RehearsalCannotBeFinalizedFromCurrentStateError({
        currentState: synchronized.state,
      }),
    )
  if (command.missingRequiredRoomActivityIds.length > 0)
    return Result.err(
      new RehearsalRequiredActivityResponsesMissingError({
        missingActivityIds: command.missingRequiredRoomActivityIds,
      }),
    )
  if (
    synchronized.state === REHEARSAL_LIFECYCLE_STATE.CONVERSING &&
    !command.confirmConversationEnd
  )
    return Result.err(
      new RehearsalActiveConversationFinalizationConfirmationRequiredError({
        confirmationRequired: true,
      }),
    )
  return Result.ok<RehearsalLifecycleSnapshot>({
    ...synchronized,
    state: REHEARSAL_LIFECYCLE_STATE.COMPLETED,
    conversationEndedAt: synchronized.conversationEndedAt ?? now,
    completedAt: now,
    version: synchronized.version + 1,
  })
}

export function archiveUnfinishedRehearsal(
  rehearsal: RehearsalLifecycleSnapshot,
  now: Date,
) {
  const synchronized = synchronizeRehearsalLifecycle(rehearsal, now)
  if (
    [
      REHEARSAL_LIFECYCLE_STATE.COMPLETED,
      REHEARSAL_LIFECYCLE_STATE.EXPIRED,
    ].includes(synchronized.state as never)
  )
    return synchronized
  return {
    ...synchronized,
    state: REHEARSAL_LIFECYCLE_STATE.ARCHIVED,
    archivedAt: now,
    version: synchronized.version + 1,
  }
}
