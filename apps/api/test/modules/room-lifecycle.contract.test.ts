import assert from 'node:assert/strict'
import { describe, test } from 'vitest'
import {
  archiveRehearsalRoom,
  extendRehearsalRoomDueDate,
  publishRehearsalRoom,
  REHEARSAL_ROOM_LIFECYCLE_STATE,
  RehearsalRoomDueDateHasElapsedError,
  RehearsalRoomDueDateMustBeExtendedError,
  RehearsalRoomPublicationRequirementsMissingError,
  authorizeRehearsalRoomDeletion,
  authorizeRehearsalRoomDraftEdit,
  listRehearsalRoomAllowedCommands,
  REHEARSAL_ROOM_COMMAND,
  RehearsalRoomCannotBeDeletedFromCurrentStateError,
  RehearsalRoomCannotBeEditedFromCurrentStateError,
  RehearsalRoomDeletionConfirmationRequiredError,
  RehearsalRoomWithEvidenceCannotBeDeletedError,
  type RehearsalRoomLifecycleSnapshot,
} from '../../src/modules/rooms/room-lifecycle'

const now = new Date('2026-08-15T12:00:00.000Z')
function draftRoom(): RehearsalRoomLifecycleSnapshot {
  return { state: 'draft', dueAt: null, authoringTimezone: null, conversationDurationSeconds: null, publishedAt: null, archivedAt: null, version: 0 }
}

describe('Room lifecycle module interface', () => {
  test('publishes only a complete draft with a future due date', () => {
    const result = publishRehearsalRoom(draftRoom(), {
      dueAt: new Date('2026-08-16T12:00:00.000Z'), authoringTimezone: 'America/Santarem',
      conversationDurationSeconds: 1_800, experienceComplete: true,
    }, now)
    assert.equal(result.isOk(), true)
    if (result.isErr()) return
    assert.equal(result.value.state, REHEARSAL_ROOM_LIFECYCLE_STATE.PUBLISHED)
    assert.equal(result.value.version, 1)
    assert.equal(result.value.publishedAt, now)
  })

  test('returns all missing publication requirements together', () => {
    const result = publishRehearsalRoom(draftRoom(), {
      dueAt: now, authoringTimezone: 'not/a-timezone', conversationDurationSeconds: 0, experienceComplete: false,
    }, now)
    assert.equal(result.isErr(), true)
    if (result.isOk()) return
    assert.ok(result.error instanceof RehearsalRoomPublicationRequirementsMissingError)
    assert.deepEqual(result.error.missingRequirements, ['dueDate', 'authoringTimezone', 'conversationDuration', 'experience'])
  })

  test('extends a live published due date forward only and never resurrects it', () => {
    const room = { ...draftRoom(), state: REHEARSAL_ROOM_LIFECYCLE_STATE.PUBLISHED, dueAt: new Date('2026-08-16T12:00:00.000Z') }
    const shorter = extendRehearsalRoomDueDate(room, new Date('2026-08-16T11:00:00.000Z'), now)
    assert.equal(shorter.isErr(), true)
    if (shorter.isErr()) assert.ok(shorter.error instanceof RehearsalRoomDueDateMustBeExtendedError)
    const elapsed = extendRehearsalRoomDueDate(room, new Date('2026-08-18T12:00:00.000Z'), room.dueAt)
    assert.equal(elapsed.isErr(), true)
    if (elapsed.isErr()) assert.ok(elapsed.error instanceof RehearsalRoomDueDateHasElapsedError)
  })

  test('archives a published room irreversibly', () => {
    const published = { ...draftRoom(), state: REHEARSAL_ROOM_LIFECYCLE_STATE.PUBLISHED, dueAt: new Date('2026-08-16T12:00:00.000Z') }
    const archived = archiveRehearsalRoom(published, now)
    assert.equal(archived.isOk(), true)
    if (archived.isErr()) return
    assert.equal(archived.value.state, REHEARSAL_ROOM_LIFECYCLE_STATE.ARCHIVED)
    assert.equal(archiveRehearsalRoom(archived.value, now).isErr(), true)
  })

  test('freezes the published experience against further authoring', () => {
    const published = { ...draftRoom(), state: REHEARSAL_ROOM_LIFECYCLE_STATE.PUBLISHED, dueAt: new Date('2026-08-16T12:00:00.000Z') }
    assert.equal(authorizeRehearsalRoomDraftEdit(draftRoom()).isOk(), true)
    const blocked = authorizeRehearsalRoomDraftEdit(published)
    assert.equal(blocked.isErr(), true)
    if (blocked.isErr()) assert.ok(blocked.error instanceof RehearsalRoomCannotBeEditedFromCurrentStateError)
  })

  test('deletes a draft directly but demands data-loss confirmation for an archived room', () => {
    const draft = draftRoom()
    const archived = { ...draft, state: REHEARSAL_ROOM_LIFECYCLE_STATE.ARCHIVED, archivedAt: now }
    const published = { ...draft, state: REHEARSAL_ROOM_LIFECYCLE_STATE.PUBLISHED, dueAt: new Date('2026-08-16T12:00:00.000Z') }

    assert.equal(authorizeRehearsalRoomDeletion('room-1', draft, { confirmPermanentDataLoss: false, hasRehearsalEvidence: false }).isOk(), true)

    const draftWithEvidence = authorizeRehearsalRoomDeletion('room-1', draft, { confirmPermanentDataLoss: true, hasRehearsalEvidence: true })
    assert.equal(draftWithEvidence.isErr(), true)
    if (draftWithEvidence.isErr()) assert.ok(draftWithEvidence.error instanceof RehearsalRoomWithEvidenceCannotBeDeletedError)

    const unconfirmed = authorizeRehearsalRoomDeletion('room-1', archived, { confirmPermanentDataLoss: false, hasRehearsalEvidence: true })
    assert.equal(unconfirmed.isErr(), true)
    if (unconfirmed.isErr()) assert.ok(unconfirmed.error instanceof RehearsalRoomDeletionConfirmationRequiredError)
    assert.equal(authorizeRehearsalRoomDeletion('room-1', archived, { confirmPermanentDataLoss: true, hasRehearsalEvidence: true }).isOk(), true)

    const publishedDeletion = authorizeRehearsalRoomDeletion('room-1', published, { confirmPermanentDataLoss: true, hasRehearsalEvidence: false })
    assert.equal(publishedDeletion.isErr(), true)
    if (publishedDeletion.isErr()) assert.ok(publishedDeletion.error instanceof RehearsalRoomCannotBeDeletedFromCurrentStateError)
  })

  test('lists exactly the Instructor commands each state accepts', () => {
    const futureDueAt = new Date('2026-08-16T12:00:00.000Z')
    const published: RehearsalRoomLifecycleSnapshot = { ...draftRoom(), state: 'published', dueAt: futureDueAt, publishedAt: now, version: 1 }
    assert.deepEqual(listRehearsalRoomAllowedCommands(draftRoom(), now), [
      REHEARSAL_ROOM_COMMAND.EDIT_DRAFT,
      REHEARSAL_ROOM_COMMAND.PUBLISH,
      REHEARSAL_ROOM_COMMAND.DUPLICATE,
      REHEARSAL_ROOM_COMMAND.DELETE,
    ])
    assert.deepEqual(listRehearsalRoomAllowedCommands(published, now), [
      REHEARSAL_ROOM_COMMAND.EXTEND_DUE_DATE,
      REHEARSAL_ROOM_COMMAND.ARCHIVE,
      REHEARSAL_ROOM_COMMAND.DUPLICATE,
    ])
    // An elapsed due date can no longer be extended, but the Room can still be archived.
    assert.deepEqual(listRehearsalRoomAllowedCommands(published, new Date('2026-08-17T12:00:00.000Z')), [
      REHEARSAL_ROOM_COMMAND.ARCHIVE,
      REHEARSAL_ROOM_COMMAND.DUPLICATE,
    ])
    assert.deepEqual(listRehearsalRoomAllowedCommands({ ...published, state: 'archived', archivedAt: now, version: 2 }, now), [
      REHEARSAL_ROOM_COMMAND.DUPLICATE,
      REHEARSAL_ROOM_COMMAND.DELETE,
    ])
  })
})
