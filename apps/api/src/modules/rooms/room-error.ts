import { TaggedError } from 'better-result'

export const REHEARSAL_ROOM_ERROR_NAME = {
  NOT_FOUND: 'RehearsalRoomNotFoundError',
} as const

/** The Room was removed between its owner's authorization and the command. */
export class RehearsalRoomNotFoundError extends TaggedError(REHEARSAL_ROOM_ERROR_NAME.NOT_FOUND)<{
  roomId: string
}> {}
