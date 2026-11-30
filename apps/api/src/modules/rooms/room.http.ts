import {
  ROOM_LIFECYCLE_HTTP_ERROR_CODE,
  type RoomLifecycleHttpErrorResponse,
} from '@rehearsal/shared/contracts/room'
import type { HttpErrorMessageResponse } from '@rehearsal/shared/contracts/http-error'
import { StatusCodes } from 'http-status-codes'
import type { DomainHttpError } from '../../transport/domain-error.http.js'
import { REHEARSAL_ROOM_ERROR_NAME, type RehearsalRoomNotFoundError } from './room-error.js'
import {
  REHEARSAL_ROOM_LIFECYCLE_ERROR_NAME,
  type RehearsalRoomCannotBeArchivedFromCurrentStateError,
  type RehearsalRoomCannotBeDeletedFromCurrentStateError,
  type RehearsalRoomCannotBeEditedFromCurrentStateError,
  type RehearsalRoomCannotBePublishedFromCurrentStateError,
  type RehearsalRoomDeletionConfirmationRequiredError,
  type RehearsalRoomDueDateCannotBeExtendedFromCurrentStateError,
  type RehearsalRoomDueDateHasElapsedError,
  type RehearsalRoomDueDateMustBeExtendedError,
  type RehearsalRoomPublicationRequirementsMissingError,
  type RehearsalRoomWithEvidenceCannotBeDeletedError,
} from './room-lifecycle.js'

export type RehearsalRoomExpectedError =
  | RehearsalRoomNotFoundError
  | RehearsalRoomCannotBeArchivedFromCurrentStateError
  | RehearsalRoomCannotBeDeletedFromCurrentStateError
  | RehearsalRoomCannotBeEditedFromCurrentStateError
  | RehearsalRoomCannotBePublishedFromCurrentStateError
  | RehearsalRoomDeletionConfirmationRequiredError
  | RehearsalRoomDueDateCannotBeExtendedFromCurrentStateError
  | RehearsalRoomDueDateHasElapsedError
  | RehearsalRoomDueDateMustBeExtendedError
  | RehearsalRoomPublicationRequirementsMissingError
  | RehearsalRoomWithEvidenceCannotBeDeletedError

const REHEARSAL_ROOM_EXPECTED_ERROR_NAMES: ReadonlySet<string> = new Set<string>([
  ...Object.values(REHEARSAL_ROOM_ERROR_NAME),
  ...Object.values(REHEARSAL_ROOM_LIFECYCLE_ERROR_NAME),
])

export function isRehearsalRoomExpectedError(error: Error): error is RehearsalRoomExpectedError {
  return REHEARSAL_ROOM_EXPECTED_ERROR_NAMES.has(error.name)
}

type RehearsalRoomHttpError = DomainHttpError<RoomLifecycleHttpErrorResponse | HttpErrorMessageResponse>

export function mapRehearsalRoomErrorToHttp(error: RehearsalRoomExpectedError): RehearsalRoomHttpError {
  return error.match<RehearsalRoomExpectedError, RehearsalRoomHttpError>({
    RehearsalRoomNotFoundError: () => ({ statusCode: StatusCodes.NOT_FOUND, message: 'room not found' }),
    RehearsalRoomDueDateHasElapsedError: (matchedError) => ({ statusCode: StatusCodes.CONFLICT, code: ROOM_LIFECYCLE_HTTP_ERROR_CODE.ROOM_DUE_DATE_HAS_ELAPSED, message: 'the Room due date has already elapsed', details: { dueAt: matchedError.dueAt.toISOString() } }),
    RehearsalRoomDueDateMustBeExtendedError: (matchedError) => ({ statusCode: StatusCodes.UNPROCESSABLE_ENTITY, code: ROOM_LIFECYCLE_HTTP_ERROR_CODE.ROOM_DUE_DATE_MUST_BE_EXTENDED, message: 'a Room due date can only be moved later', details: { currentDueAt: matchedError.currentDueAt.toISOString(), requestedDueAt: matchedError.requestedDueAt.toISOString() } }),
    RehearsalRoomPublicationRequirementsMissingError: (matchedError) => ({ statusCode: StatusCodes.UNPROCESSABLE_ENTITY, code: ROOM_LIFECYCLE_HTTP_ERROR_CODE.ROOM_PUBLICATION_REQUIREMENTS_MISSING, message: 'the Room is missing required publication information', details: { missingRequirements: matchedError.missingRequirements } }),
    RehearsalRoomCannotBePublishedFromCurrentStateError: (matchedError) => ({ statusCode: StatusCodes.CONFLICT, code: ROOM_LIFECYCLE_HTTP_ERROR_CODE.ROOM_CANNOT_BE_PUBLISHED_FROM_CURRENT_STATE, message: 'only a Draft Room can be published', details: { currentState: matchedError.currentState } }),
    RehearsalRoomDueDateCannotBeExtendedFromCurrentStateError: (matchedError) => ({ statusCode: StatusCodes.CONFLICT, code: ROOM_LIFECYCLE_HTTP_ERROR_CODE.ROOM_DUE_DATE_CANNOT_BE_EXTENDED_FROM_CURRENT_STATE, message: 'only a Published Room with a due date can be extended', details: { currentState: matchedError.currentState } }),
    RehearsalRoomCannotBeArchivedFromCurrentStateError: (matchedError) => ({ statusCode: StatusCodes.CONFLICT, code: ROOM_LIFECYCLE_HTTP_ERROR_CODE.ROOM_CANNOT_BE_ARCHIVED_FROM_CURRENT_STATE, message: 'only a Published Room can be archived', details: { currentState: matchedError.currentState } }),
    RehearsalRoomCannotBeEditedFromCurrentStateError: (matchedError) => ({ statusCode: StatusCodes.CONFLICT, code: ROOM_LIFECYCLE_HTTP_ERROR_CODE.ROOM_CANNOT_BE_EDITED_FROM_CURRENT_STATE, message: 'a published Room experience is immutable', details: { currentState: matchedError.currentState } }),
    RehearsalRoomCannotBeDeletedFromCurrentStateError: (matchedError) => ({ statusCode: StatusCodes.CONFLICT, code: ROOM_LIFECYCLE_HTTP_ERROR_CODE.ROOM_CANNOT_BE_DELETED_FROM_CURRENT_STATE, message: 'only a Draft or Archived Room can be deleted', details: { currentState: matchedError.currentState } }),
    RehearsalRoomDeletionConfirmationRequiredError: (matchedError) => ({ statusCode: StatusCodes.UNPROCESSABLE_ENTITY, code: ROOM_LIFECYCLE_HTTP_ERROR_CODE.ROOM_DELETION_CONFIRMATION_REQUIRED, message: 'deleting this Room permanently removes its Rehearsals and Evidence', details: { roomId: matchedError.roomId } }),
    RehearsalRoomWithEvidenceCannotBeDeletedError: (matchedError) => ({ statusCode: StatusCodes.CONFLICT, code: ROOM_LIFECYCLE_HTTP_ERROR_CODE.ROOM_WITH_EVIDENCE_CANNOT_BE_DELETED, message: 'this Room already holds Rehearsal Evidence', details: { roomId: matchedError.roomId } }),
  })
}
