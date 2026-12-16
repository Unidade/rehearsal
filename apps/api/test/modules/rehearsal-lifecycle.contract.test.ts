import assert from 'node:assert/strict'
import { test } from 'vitest'
import { assertRehearsalLifecycleSnapshotIsValid, finalizeRehearsal, getRehearsalEffectiveConversationEnd, REHEARSAL_LIFECYCLE_STATE, RehearsalActiveConversationFinalizationConfirmationRequiredError, RehearsalRequiredActivityResponsesMissingError, RehearsalStudentConversationAlreadyActiveError, startRehearsal, synchronizeRehearsalLifecycle, type RehearsalLifecycleSnapshot } from '../../src/modules/rehearsals/rehearsal-lifecycle'

const readyAt = new Date('2026-08-15T12:00:00.000Z')
function readyRehearsal(): RehearsalLifecycleSnapshot { return { state: 'ready', roomDueAt: new Date('2026-08-15T13:00:00.000Z'), conversationDurationSeconds: 1_800, readyAt, startedAt: null, conversationEndedAt: null, completedAt: null, expiredAt: null, archivedAt: null, initialInteractionMode: null, version: 0 } }

test('Start establishes authoritative timing and is idempotent', () => {
  const started = startRehearsal(readyRehearsal(), { initialInteractionMode: 'voice' }, new Date('2026-08-15T12:10:00.000Z'), [])
  assert.equal(started.isOk(), true)
  if (started.isErr()) return
  const retried = startRehearsal(started.value, { initialInteractionMode: 'text' }, new Date('2026-08-15T12:11:00.000Z'), [])
  assert.deepEqual(retried.isOk() ? retried.value : null, started.value)
})

test('a Student holds one conversation at a time; Start resumes it and an elapsed clock releases it', () => {
  const other = { ...readyRehearsal(), state: REHEARSAL_LIFECYCLE_STATE.CONVERSING, startedAt: new Date('2026-08-15T12:00:00.000Z') }
  const candidates = [{ rehearsalId: 'other-rehearsal', snapshot: other }]
  const refused = startRehearsal(readyRehearsal(), { initialInteractionMode: 'voice' }, new Date('2026-08-15T12:10:00.000Z'), candidates)
  assert.ok(refused.isErr() && refused.error instanceof RehearsalStudentConversationAlreadyActiveError)
  assert.equal(refused.isErr() ? refused.error.activeRehearsalId : null, 'other-rehearsal')

  // The other conversation's 30 minutes elapsed at 12:30: it is Completing, not active.
  const released = startRehearsal(readyRehearsal(), { initialInteractionMode: 'voice' }, new Date('2026-08-15T12:31:00.000Z'), candidates)
  assert.equal(released.isOk() ? released.value.state : null, REHEARSAL_LIFECYCLE_STATE.CONVERSING)

  // Resuming the Student's own conversation is never refused.
  if (released.isErr()) return
  const resumed = startRehearsal(released.value, { initialInteractionMode: 'text' }, new Date('2026-08-15T12:32:00.000Z'), [{ rehearsalId: 'stale', snapshot: { ...other, startedAt: new Date('2026-08-15T12:31:30.000Z') } }])
  assert.deepEqual(resumed.isOk() ? resumed.value : null, released.value)

  for (const state of [REHEARSAL_LIFECYCLE_STATE.READY, REHEARSAL_LIFECYCLE_STATE.COMPLETING]) {
    const idle = { ...other, state, startedAt: state === REHEARSAL_LIFECYCLE_STATE.READY ? null : other.startedAt, conversationEndedAt: state === REHEARSAL_LIFECYCLE_STATE.COMPLETING ? new Date('2026-08-15T12:05:00.000Z') : null }
    assert.equal(startRehearsal(readyRehearsal(), { initialInteractionMode: 'voice' }, new Date('2026-08-15T12:10:00.000Z'), [{ rehearsalId: 'idle', snapshot: idle }]).isOk(), true, state)
  }
})

test('effective conversation end is capped by the Room due date', () => {
  const started = { ...readyRehearsal(), state: REHEARSAL_LIFECYCLE_STATE.CONVERSING, startedAt: new Date('2026-08-15T12:45:00.000Z') }
  assert.equal(getRehearsalEffectiveConversationEnd(started)?.toISOString(), '2026-08-15T13:00:00.000Z')
})

test('timeout transitions and finalization preserve lifecycle rules', () => {
  const started = { ...readyRehearsal(), state: REHEARSAL_LIFECYCLE_STATE.CONVERSING, startedAt: new Date('2026-08-15T12:10:00.000Z') }
  const completing = synchronizeRehearsalLifecycle(started, new Date('2026-08-15T12:40:00.000Z'))
  assert.equal(completing.state, REHEARSAL_LIFECYCLE_STATE.COMPLETING)
  const missing = finalizeRehearsal(completing, { missingRequiredRoomActivityIds: ['activity-a'], confirmConversationEnd: true }, new Date('2026-08-15T12:45:00.000Z'))
  assert.equal(missing.isErr(), true)
  if (missing.isErr()) assert.ok(missing.error instanceof RehearsalRequiredActivityResponsesMissingError)
})

test('active conversation finalization requires confirmation', () => {
  const started = { ...readyRehearsal(), state: REHEARSAL_LIFECYCLE_STATE.CONVERSING, startedAt: new Date('2026-08-15T12:10:00.000Z') }
  const result = finalizeRehearsal(started, { missingRequiredRoomActivityIds: [], confirmConversationEnd: false }, new Date('2026-08-15T12:20:00.000Z'))
  assert.equal(result.isErr(), true)
  if (result.isErr()) assert.ok(result.error instanceof RehearsalActiveConversationFinalizationConfirmationRequiredError)
})

test('invalid lifecycle timestamps are rejected', () => {
  assert.throws(() => assertRehearsalLifecycleSnapshotIsValid({ ...readyRehearsal(), startedAt: readyAt }), /startedAt must be null/)
})
