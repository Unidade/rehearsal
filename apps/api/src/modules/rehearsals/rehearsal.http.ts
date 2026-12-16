import {
  REHEARSAL_LIFECYCLE_HTTP_ERROR_CODE,
  type RehearsalLifecycleHttpErrorResponse,
} from '@rehearsal/shared/contracts/rehearsal'
import type { HttpErrorMessageResponse } from '@rehearsal/shared/contracts/http-error'
import { StatusCodes } from 'http-status-codes'
import type { DomainHttpError } from '../../transport/domain-error.http.js'
import {
  REHEARSAL_ERROR_NAME,
  type RehearsalActivityNotFoundInRoomError,
  type RehearsalEntryInvitationRequiredError,
  type RehearsalEntryRoomUnavailableError,
  type RehearsalFinalizationActivityResponseDuplicatedError,
  type RehearsalNotEnteredError,
  type RehearsalNotFoundError,
  type RehearsalNotFoundInRoomError,
} from './rehearsal-error.js'
import {
  REHEARSAL_LIFECYCLE_ERROR_NAME,
  type RehearsalActiveConversationFinalizationConfirmationRequiredError,
  type RehearsalCannotBeFinalizedFromCurrentStateError,
  type RehearsalCannotBeStartedFromCurrentStateError,
  type RehearsalCapabilityUnavailableInCurrentStateError,
  type RehearsalInteractionUnavailableError,
  type RehearsalLifecycleSnapshotCorruptedError,
  type RehearsalLifecycleVersionConflictError,
  type RehearsalRequiredActivityResponsesMissingError,
  type RehearsalStudentConversationAlreadyActiveError,
} from './rehearsal-lifecycle.js'
import {
  REHEARSAL_LIVE_ERROR_NAME,
  type RehearsalLiveStreamNotFoundError,
} from './rehearsal-live-events.js'

export type RehearsalExpectedError =
  | RehearsalActivityNotFoundInRoomError
  | RehearsalEntryInvitationRequiredError
  | RehearsalEntryRoomUnavailableError
  | RehearsalFinalizationActivityResponseDuplicatedError
  | RehearsalNotEnteredError
  | RehearsalNotFoundError
  | RehearsalNotFoundInRoomError
  | RehearsalActiveConversationFinalizationConfirmationRequiredError
  | RehearsalCannotBeFinalizedFromCurrentStateError
  | RehearsalCannotBeStartedFromCurrentStateError
  | RehearsalCapabilityUnavailableInCurrentStateError
  | RehearsalInteractionUnavailableError
  | RehearsalLifecycleSnapshotCorruptedError
  | RehearsalLifecycleVersionConflictError
  | RehearsalLiveStreamNotFoundError
  | RehearsalRequiredActivityResponsesMissingError
  | RehearsalStudentConversationAlreadyActiveError

const REHEARSAL_EXPECTED_ERROR_NAMES: ReadonlySet<string> = new Set<string>([
  ...Object.values(REHEARSAL_ERROR_NAME),
  ...Object.values(REHEARSAL_LIFECYCLE_ERROR_NAME),
  ...Object.values(REHEARSAL_LIVE_ERROR_NAME),
])

export function isRehearsalExpectedError(
  error: Error,
): error is RehearsalExpectedError {
  return REHEARSAL_EXPECTED_ERROR_NAMES.has(error.name)
}

type RehearsalHttpError = DomainHttpError<
  RehearsalLifecycleHttpErrorResponse | HttpErrorMessageResponse
>

export function mapRehearsalErrorToHttp(
  error: RehearsalExpectedError,
): RehearsalHttpError {
  return error.match<RehearsalExpectedError, RehearsalHttpError>({
    RehearsalNotFoundError: () => ({
      statusCode: StatusCodes.NOT_FOUND,
      message: 'rehearsal not found',
    }),
    RehearsalNotEnteredError: () => ({
      statusCode: StatusCodes.FORBIDDEN,
      message: 'enter the room before interacting',
    }),
    RehearsalNotFoundInRoomError: () => ({
      statusCode: StatusCodes.NOT_FOUND,
      message: 'rehearsal not found in room',
    }),
    RehearsalEntryRoomUnavailableError: () => ({
      statusCode: StatusCodes.NOT_FOUND,
      message: 'room not found',
    }),
    RehearsalEntryInvitationRequiredError: () => ({
      statusCode: StatusCodes.FORBIDDEN,
      message: 'an invitation is required',
    }),
    RehearsalActivityNotFoundInRoomError: () => ({
      statusCode: StatusCodes.NOT_FOUND,
      message: 'activity not found in room',
    }),
    RehearsalFinalizationActivityResponseDuplicatedError: (matchedError) => ({
      statusCode: StatusCodes.UNPROCESSABLE_ENTITY,
      code: REHEARSAL_LIFECYCLE_HTTP_ERROR_CODE.DUPLICATE_ACTIVITY_ANSWERS,
      message: 'send at most one answer per Activity',
      details: { activityIds: matchedError.activityIds },
    }),
    RehearsalCannotBeStartedFromCurrentStateError: (matchedError) => ({
      statusCode: StatusCodes.CONFLICT,
      code: REHEARSAL_LIFECYCLE_HTTP_ERROR_CODE.CANNOT_BE_STARTED_FROM_CURRENT_STATE,
      message: 'only a Ready Rehearsal can be started',
      details: { currentState: matchedError.currentState },
    }),
    RehearsalCannotBeFinalizedFromCurrentStateError: (matchedError) => ({
      statusCode: StatusCodes.CONFLICT,
      code: REHEARSAL_LIFECYCLE_HTTP_ERROR_CODE.CANNOT_BE_FINALIZED_FROM_CURRENT_STATE,
      message: 'this Rehearsal can no longer be finalized',
      details: { currentState: matchedError.currentState },
    }),
    RehearsalRequiredActivityResponsesMissingError: (matchedError) => ({
      statusCode: StatusCodes.UNPROCESSABLE_ENTITY,
      code: REHEARSAL_LIFECYCLE_HTTP_ERROR_CODE.REQUIRED_ACTIVITY_RESPONSES_MISSING,
      message: 'answer every required Activity before finalizing',
      details: { missingActivityIds: matchedError.missingActivityIds },
    }),
    RehearsalActiveConversationFinalizationConfirmationRequiredError: () => ({
      statusCode: StatusCodes.UNPROCESSABLE_ENTITY,
      code: REHEARSAL_LIFECYCLE_HTTP_ERROR_CODE.ACTIVE_CONVERSATION_FINALIZATION_CONFIRMATION_REQUIRED,
      message: 'finalizing now ends the conversation and locks your answers',
      details: { confirmationRequired: true },
    }),
    RehearsalLifecycleVersionConflictError: (matchedError) => ({
      statusCode: StatusCodes.CONFLICT,
      code: REHEARSAL_LIFECYCLE_HTTP_ERROR_CODE.LIFECYCLE_VERSION_CONFLICT,
      message:
        'this Rehearsal changed in another request; reload and try again',
      details: {
        rehearsalId: matchedError.rehearsalId,
        expectedVersion: matchedError.expectedVersion,
      },
    }),
    RehearsalCapabilityUnavailableInCurrentStateError: (matchedError) => ({
      statusCode: StatusCodes.CONFLICT,
      code: REHEARSAL_LIFECYCLE_HTTP_ERROR_CODE.CAPABILITY_UNAVAILABLE_IN_CURRENT_STATE,
      message: 'this Rehearsal phase no longer allows that action',
      details: {
        capability: matchedError.capability,
        currentState: matchedError.currentState,
      },
    }),
    RehearsalInteractionUnavailableError: (matchedError) => ({
      statusCode: StatusCodes.FORBIDDEN,
      code: REHEARSAL_LIFECYCLE_HTTP_ERROR_CODE.INTERACTION_UNAVAILABLE,
      message: 'this Rehearsal is read-only',
      details: { reason: matchedError.reason },
    }),
    RehearsalLifecycleSnapshotCorruptedError: (matchedError) => ({
      statusCode: StatusCodes.CONFLICT,
      code: REHEARSAL_LIFECYCLE_HTTP_ERROR_CODE.LIFECYCLE_SNAPSHOT_CORRUPTED,
      message: 'this Rehearsal record is inconsistent and cannot be opened',
      details: {
        rehearsalId: matchedError.rehearsalId,
        roomId: matchedError.roomId,
        roomName: matchedError.roomName,
        roomInvitationCode: matchedError.roomInvitationCode,
        currentState: matchedError.currentState,
        violatedInvariant: matchedError.violatedInvariant,
      },
    }),
    RehearsalStudentConversationAlreadyActiveError: (matchedError) => ({
      statusCode: StatusCodes.CONFLICT,
      code: REHEARSAL_LIFECYCLE_HTTP_ERROR_CODE.STUDENT_CONVERSATION_ALREADY_ACTIVE,
      message: 'another of your Rehearsals is still in conversation',
      details: { activeRehearsalId: matchedError.activeRehearsalId },
    }),
    RehearsalLiveStreamNotFoundError: (matchedError) => ({
      statusCode: StatusCodes.NOT_FOUND,
      code: REHEARSAL_LIFECYCLE_HTTP_ERROR_CODE.LIVE_STREAM_NOT_FOUND,
      message: 'the Rehearsal live stream was not found',
      details: { rehearsalId: matchedError.rehearsalId },
    }),
  })
}
