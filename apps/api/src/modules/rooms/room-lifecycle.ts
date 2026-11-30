import { Result, TaggedError } from 'better-result'
import {
  ROOM_COMMAND as REHEARSAL_ROOM_COMMAND,
  ROOM_PUBLICATION_REQUIREMENT as REHEARSAL_ROOM_PUBLICATION_REQUIREMENT,
  type RoomCommand as RehearsalRoomCommand,
  ROOM_LIFECYCLE_STATE as REHEARSAL_ROOM_LIFECYCLE_STATE,
  type RoomPublicationRequirement as RehearsalRoomPublicationRequirement,
  type RoomLifecycleState as RehearsalRoomLifecycleState,
} from '@rehearsal/shared'

export { REHEARSAL_ROOM_COMMAND, REHEARSAL_ROOM_LIFECYCLE_STATE, REHEARSAL_ROOM_PUBLICATION_REQUIREMENT }
export type { RehearsalRoomCommand, RehearsalRoomLifecycleState }

export const REHEARSAL_ROOM_LIFECYCLE_ERROR_NAME = {
  CANNOT_BE_PUBLISHED_FROM_CURRENT_STATE: 'RehearsalRoomCannotBePublishedFromCurrentStateError',
  PUBLICATION_REQUIREMENTS_MISSING: 'RehearsalRoomPublicationRequirementsMissingError',
  DUE_DATE_MUST_BE_EXTENDED: 'RehearsalRoomDueDateMustBeExtendedError',
  DUE_DATE_HAS_ELAPSED: 'RehearsalRoomDueDateHasElapsedError',
  DUE_DATE_CANNOT_BE_EXTENDED_FROM_CURRENT_STATE: 'RehearsalRoomDueDateCannotBeExtendedFromCurrentStateError',
  CANNOT_BE_ARCHIVED_FROM_CURRENT_STATE: 'RehearsalRoomCannotBeArchivedFromCurrentStateError',
  CANNOT_BE_EDITED_FROM_CURRENT_STATE: 'RehearsalRoomCannotBeEditedFromCurrentStateError',
  CANNOT_BE_DELETED_FROM_CURRENT_STATE: 'RehearsalRoomCannotBeDeletedFromCurrentStateError',
  WITH_EVIDENCE_CANNOT_BE_DELETED: 'RehearsalRoomWithEvidenceCannotBeDeletedError',
  DELETION_CONFIRMATION_REQUIRED: 'RehearsalRoomDeletionConfirmationRequiredError',
} as const

export type RehearsalRoomLifecycleSnapshot = {
  state: RehearsalRoomLifecycleState
  dueAt: Date | null
  authoringTimezone: string | null
  conversationDurationSeconds: number | null
  publishedAt: Date | null
  archivedAt: Date | null
  version: number
}

export class RehearsalRoomCannotBePublishedFromCurrentStateError extends TaggedError(REHEARSAL_ROOM_LIFECYCLE_ERROR_NAME.CANNOT_BE_PUBLISHED_FROM_CURRENT_STATE)<{
  currentState: RehearsalRoomLifecycleState
}> {}

export class RehearsalRoomPublicationRequirementsMissingError extends TaggedError(REHEARSAL_ROOM_LIFECYCLE_ERROR_NAME.PUBLICATION_REQUIREMENTS_MISSING)<{
  missingRequirements: RehearsalRoomPublicationRequirement[]
}> {}

export class RehearsalRoomDueDateMustBeExtendedError extends TaggedError(REHEARSAL_ROOM_LIFECYCLE_ERROR_NAME.DUE_DATE_MUST_BE_EXTENDED)<{
  currentDueAt: Date
  requestedDueAt: Date
}> {}

export class RehearsalRoomDueDateHasElapsedError extends TaggedError(REHEARSAL_ROOM_LIFECYCLE_ERROR_NAME.DUE_DATE_HAS_ELAPSED)<{
  dueAt: Date
}> {}

export class RehearsalRoomDueDateCannotBeExtendedFromCurrentStateError extends TaggedError(REHEARSAL_ROOM_LIFECYCLE_ERROR_NAME.DUE_DATE_CANNOT_BE_EXTENDED_FROM_CURRENT_STATE)<{
  currentState: RehearsalRoomLifecycleState
}> {}

export class RehearsalRoomCannotBeArchivedFromCurrentStateError extends TaggedError(REHEARSAL_ROOM_LIFECYCLE_ERROR_NAME.CANNOT_BE_ARCHIVED_FROM_CURRENT_STATE)<{
  currentState: RehearsalRoomLifecycleState
}> {}

export class RehearsalRoomCannotBeEditedFromCurrentStateError extends TaggedError(REHEARSAL_ROOM_LIFECYCLE_ERROR_NAME.CANNOT_BE_EDITED_FROM_CURRENT_STATE)<{
  currentState: RehearsalRoomLifecycleState
}> {}

export class RehearsalRoomCannotBeDeletedFromCurrentStateError extends TaggedError(REHEARSAL_ROOM_LIFECYCLE_ERROR_NAME.CANNOT_BE_DELETED_FROM_CURRENT_STATE)<{
  currentState: RehearsalRoomLifecycleState
}> {}

export class RehearsalRoomWithEvidenceCannotBeDeletedError extends TaggedError(REHEARSAL_ROOM_LIFECYCLE_ERROR_NAME.WITH_EVIDENCE_CANNOT_BE_DELETED)<{
  roomId: string
}> {}

export class RehearsalRoomDeletionConfirmationRequiredError extends TaggedError(REHEARSAL_ROOM_LIFECYCLE_ERROR_NAME.DELETION_CONFIRMATION_REQUIRED)<{
  roomId: string
}> {}

function isValidIanaTimezone(timezone: string) {
  try {
    new Intl.DateTimeFormat('en', { timeZone: timezone })
    return true
  } catch {
    return false
  }
}

export function publishRehearsalRoom(
  room: RehearsalRoomLifecycleSnapshot,
  command: { dueAt: Date; authoringTimezone: string; conversationDurationSeconds: number; experienceComplete: boolean },
  now: Date,
) {
  if (room.state !== REHEARSAL_ROOM_LIFECYCLE_STATE.DRAFT) {
    return Result.err(new RehearsalRoomCannotBePublishedFromCurrentStateError({ currentState: room.state }))
  }
  const missingRequirements: RehearsalRoomPublicationRequirementsMissingError['missingRequirements'] = []
  if (command.dueAt.getTime() <= now.getTime()) missingRequirements.push(REHEARSAL_ROOM_PUBLICATION_REQUIREMENT.DUE_DATE)
  if (!isValidIanaTimezone(command.authoringTimezone)) missingRequirements.push(REHEARSAL_ROOM_PUBLICATION_REQUIREMENT.AUTHORING_TIMEZONE)
  if (!Number.isInteger(command.conversationDurationSeconds) || command.conversationDurationSeconds <= 0) missingRequirements.push(REHEARSAL_ROOM_PUBLICATION_REQUIREMENT.CONVERSATION_DURATION)
  if (!command.experienceComplete) missingRequirements.push(REHEARSAL_ROOM_PUBLICATION_REQUIREMENT.EXPERIENCE)
  if (missingRequirements.length > 0) {
    return Result.err(new RehearsalRoomPublicationRequirementsMissingError({ missingRequirements }))
  }
  return Result.ok<RehearsalRoomLifecycleSnapshot>({
    ...room,
    state: REHEARSAL_ROOM_LIFECYCLE_STATE.PUBLISHED,
    dueAt: command.dueAt,
    authoringTimezone: command.authoringTimezone,
    conversationDurationSeconds: command.conversationDurationSeconds,
    publishedAt: now,
    version: room.version + 1,
  })
}

export function extendRehearsalRoomDueDate(room: RehearsalRoomLifecycleSnapshot, requestedDueAt: Date, now: Date) {
  if (room.state !== REHEARSAL_ROOM_LIFECYCLE_STATE.PUBLISHED || room.dueAt === null) {
    return Result.err(new RehearsalRoomDueDateCannotBeExtendedFromCurrentStateError({ currentState: room.state }))
  }
  if (now.getTime() >= room.dueAt.getTime()) {
    return Result.err(new RehearsalRoomDueDateHasElapsedError({ dueAt: room.dueAt }))
  }
  if (requestedDueAt.getTime() <= room.dueAt.getTime()) {
    return Result.err(new RehearsalRoomDueDateMustBeExtendedError({ currentDueAt: room.dueAt, requestedDueAt }))
  }
  return Result.ok<RehearsalRoomLifecycleSnapshot>({ ...room, dueAt: requestedDueAt, version: room.version + 1 })
}

export function archiveRehearsalRoom(room: RehearsalRoomLifecycleSnapshot, now: Date) {
  if (room.state !== REHEARSAL_ROOM_LIFECYCLE_STATE.PUBLISHED) {
    return Result.err(new RehearsalRoomCannotBeArchivedFromCurrentStateError({ currentState: room.state }))
  }
  return Result.ok<RehearsalRoomLifecycleSnapshot>({
    ...room,
    state: REHEARSAL_ROOM_LIFECYCLE_STATE.ARCHIVED,
    archivedAt: now,
    version: room.version + 1,
  })
}

export function authorizeRehearsalRoomDraftEdit(room: RehearsalRoomLifecycleSnapshot) {
  return room.state === REHEARSAL_ROOM_LIFECYCLE_STATE.DRAFT
    ? Result.ok()
    : Result.err(new RehearsalRoomCannotBeEditedFromCurrentStateError({ currentState: room.state }))
}

/**
 * A Draft never produced Evidence, so it is removed directly. An Archived Room
 * preserves Evidence for review, so its permanent removal requires the owner's
 * explicit data-loss confirmation. A Published Room is never deletable.
 */
export function authorizeRehearsalRoomDeletion(
  roomId: string,
  room: RehearsalRoomLifecycleSnapshot,
  command: { confirmPermanentDataLoss: boolean; hasRehearsalEvidence: boolean },
) {
  if (room.state === REHEARSAL_ROOM_LIFECYCLE_STATE.DRAFT) {
    return command.hasRehearsalEvidence
      ? Result.err(new RehearsalRoomWithEvidenceCannotBeDeletedError({ roomId }))
      : Result.ok()
  }
  if (room.state !== REHEARSAL_ROOM_LIFECYCLE_STATE.ARCHIVED) {
    return Result.err(new RehearsalRoomCannotBeDeletedFromCurrentStateError({ currentState: room.state }))
  }
  return command.confirmPermanentDataLoss
    ? Result.ok()
    : Result.err(new RehearsalRoomDeletionConfirmationRequiredError({ roomId }))
}

/**
 * The Instructor commands this Room's state would accept, so the browser
 * renders actions without reproducing the transition rules. Command inputs —
 * a publication schedule, a later due date, a deletion confirmation — are
 * still validated by the command itself.
 */
export function listRehearsalRoomAllowedCommands(room: RehearsalRoomLifecycleSnapshot, now: Date): RehearsalRoomCommand[] {
  const allowedCommands: RehearsalRoomCommand[] = []
  if (authorizeRehearsalRoomDraftEdit(room).isOk()) allowedCommands.push(REHEARSAL_ROOM_COMMAND.EDIT_DRAFT)
  if (room.state === REHEARSAL_ROOM_LIFECYCLE_STATE.DRAFT) allowedCommands.push(REHEARSAL_ROOM_COMMAND.PUBLISH)
  if (room.state === REHEARSAL_ROOM_LIFECYCLE_STATE.PUBLISHED && room.dueAt !== null && now.getTime() < room.dueAt.getTime()) {
    allowedCommands.push(REHEARSAL_ROOM_COMMAND.EXTEND_DUE_DATE)
  }
  if (archiveRehearsalRoom(room, now).isOk()) allowedCommands.push(REHEARSAL_ROOM_COMMAND.ARCHIVE)
  allowedCommands.push(REHEARSAL_ROOM_COMMAND.DUPLICATE)
  if (room.state === REHEARSAL_ROOM_LIFECYCLE_STATE.DRAFT || room.state === REHEARSAL_ROOM_LIFECYCLE_STATE.ARCHIVED) {
    allowedCommands.push(REHEARSAL_ROOM_COMMAND.DELETE)
  }
  return allowedCommands
}
