import { TaggedError } from 'better-result'

export const REHEARSAL_ERROR_NAME = {
  NOT_FOUND: 'RehearsalNotFoundError',
  NOT_ENTERED: 'RehearsalNotEnteredError',
  NOT_FOUND_IN_ROOM: 'RehearsalNotFoundInRoomError',
  ENTRY_ROOM_UNAVAILABLE: 'RehearsalEntryRoomUnavailableError',
  ENTRY_INVITATION_REQUIRED: 'RehearsalEntryInvitationRequiredError',
  ACTIVITY_NOT_FOUND_IN_ROOM: 'RehearsalActivityNotFoundInRoomError',
  FINALIZATION_ACTIVITY_RESPONSE_DUPLICATED:
    'RehearsalFinalizationActivityResponseDuplicatedError',
} as const

/** The Student's lifecycle command names a Rehearsal they do not own. */
export class RehearsalNotFoundError extends TaggedError(REHEARSAL_ERROR_NAME.NOT_FOUND)<{
  rehearsalId: string
}> {}

/** The Student has not entered the Room this Rehearsal belongs to. */
export class RehearsalNotEnteredError extends TaggedError(REHEARSAL_ERROR_NAME.NOT_ENTERED)<{
  rehearsalId: string
}> {}

/** The Instructor's review names a Rehearsal outside the Room they own. */
export class RehearsalNotFoundInRoomError extends TaggedError(REHEARSAL_ERROR_NAME.NOT_FOUND_IN_ROOM)<{
  rehearsalId: string
  roomId: string
}> {}

/**
 * Entry found no Room the Student may join: the key is unknown, or a first
 * entry was attempted on a Room that is not Published or is past its due date.
 * All of them read as one answer so a key cannot be probed for its Room state.
 */
export class RehearsalEntryRoomUnavailableError extends TaggedError(REHEARSAL_ERROR_NAME.ENTRY_ROOM_UNAVAILABLE) {}

/** A first entry must use the Room's invitation code, not a Rehearsal id. */
export class RehearsalEntryInvitationRequiredError extends TaggedError(REHEARSAL_ERROR_NAME.ENTRY_INVITATION_REQUIRED)<{
  roomId: string
}> {}

export class RehearsalActivityNotFoundInRoomError extends TaggedError(REHEARSAL_ERROR_NAME.ACTIVITY_NOT_FOUND_IN_ROOM)<{
  activityId: string
  roomId: string
}> {}

/** A Finalize carried more than one answer for the same Room Activity. */
export class RehearsalFinalizationActivityResponseDuplicatedError extends TaggedError(
  REHEARSAL_ERROR_NAME.FINALIZATION_ACTIVITY_RESPONSE_DUPLICATED,
)<{
  activityIds: string[]
}> {}
