import { runDatabaseWriteTransaction } from '../../db/database.js'
import { randomUUID } from 'node:crypto'
import {
  REHEARSAL_MESSAGE_MODALITY,
  REHEARSAL_MESSAGE_PURPOSE,
  REHEARSAL_MESSAGE_ROLE,
} from '@rehearsal/shared'
import { appendRehearsalMessageInTransaction } from '../conversations/message.repository.js'
import { and, eq, ne } from 'drizzle-orm'
import { Result } from 'better-result'
import {
  runDatabaseResultTransaction,
  type AppDatabaseTransaction,
} from '../../db/database.js'
import {
  rehearsalLifecycleJournalEvents,
  rehearsals,
  rooms,
  roomStakeholders,
} from '../../db/domain.schema.js'
import type { FastifyInstance } from 'fastify'
import {
  archiveUnfinishedRehearsal,
  assertRehearsalLifecycleSnapshotIsValid,
  getRehearsalEffectiveConversationEnd,
  getRehearsalReadOnlyReason,
  REHEARSAL_LIFECYCLE_JOURNAL_EVENT_TYPE,
  REHEARSAL_LIFECYCLE_STATE,
  REHEARSAL_INITIAL_INTERACTION_MODE,
  RehearsalLifecycleInvariantViolationError,
  RehearsalLifecycleSnapshotCorruptedError,
  RehearsalLifecycleVersionConflictError,
  startRehearsal,
  type RehearsalCannotBeStartedFromCurrentStateError,
  type RehearsalStudentConversationAlreadyActiveError,
  type RehearsalStudentConversationCandidate,
  synchronizeRehearsalLifecycle,
  type RehearsalInitialInteractionMode,
  type RehearsalLifecycleJournalEventType,
  type RehearsalLifecycleSnapshot,
} from './rehearsal-lifecycle.js'
import type { RehearsalRoomLifecycleState } from '../rooms/room-lifecycle.js'
import { RehearsalNotFoundError } from './rehearsal-error.js'

type RehearsalRow = typeof rehearsals.$inferSelect
type RoomRow = typeof rooms.$inferSelect

/**
 * Lifecycle timestamps persist at second precision, so every command works from
 * a truncated instant. Without it a snapshot returned in the command's response
 * would disagree with the value the next read loads back.
 */
export function currentRehearsalLifecycleInstant() {
  return new Date(Math.floor(Date.now() / 1_000) * 1_000)
}

export type RehearsalLifecycleRecord = {
  rehearsalId: string
  roomId: string
  studentId: string
  roomLifecycleState: RehearsalRoomLifecycleState
  snapshot: RehearsalLifecycleSnapshot
  rehearsal: RehearsalRow
  room: RoomRow
}

/**
 * A Rehearsal can only exist inside a Room that passed publication validation,
 * so its schedule is always complete. A missing schedule is a persistence
 * defect rather than an expected domain failure.
 */
export class RehearsalRoomScheduleMissingError extends Error {
  constructor(readonly roomId: string) {
    super(`Room ${roomId} carries a Rehearsal without a published schedule`)
    this.name = 'RehearsalRoomScheduleMissingError'
  }
}

/** Project elapsed deadlines for dashboard reads between reconciliation passes. */
export function projectRehearsalLifecycleState(
  rehearsal: RehearsalRow,
  room: RoomRow,
  now: Date,
) {
  return synchronizeRehearsalLifecycle(
    toRehearsalLifecycleSnapshot(rehearsal, room),
    now,
  ).state
}

function toRehearsalLifecycleSnapshot(
  rehearsal: RehearsalRow,
  room: RoomRow,
): RehearsalLifecycleSnapshot {
  if (room.dueAt === null || room.conversationDurationSeconds === null)
    throw new RehearsalRoomScheduleMissingError(room.id)
  return {
    state: rehearsal.lifecycleState,
    roomDueAt: room.dueAt,
    conversationDurationSeconds: room.conversationDurationSeconds,
    readyAt: rehearsal.readyAt,
    startedAt: rehearsal.startedAt,
    conversationEndedAt: rehearsal.conversationEndedAt,
    completedAt: rehearsal.completedAt,
    expiredAt: rehearsal.expiredAt,
    archivedAt: rehearsal.archivedAt,
    initialInteractionMode: rehearsal.initialInteractionMode,
    version: rehearsal.lifecycleVersion,
  }
}

/**
 * The single seam every persisted Rehearsal passes through on its way into the
 * domain. Validating here means no caller can reason about — or project to the
 * browser — a record whose own invariants no longer hold: the lifecycle rules
 * decide once, in the API, and every route inherits that answer.
 */
function toRehearsalLifecycleRecord(
  rehearsal: RehearsalRow,
  room: RoomRow,
): Result<RehearsalLifecycleRecord, RehearsalLifecycleSnapshotCorruptedError> {
  const snapshot = toRehearsalLifecycleSnapshot(rehearsal, room)
  try {
    assertRehearsalLifecycleSnapshotIsValid(snapshot)
  } catch (error) {
    if (!(error instanceof RehearsalLifecycleInvariantViolationError))
      throw error
    return Result.err(
      new RehearsalLifecycleSnapshotCorruptedError({
        rehearsalId: rehearsal.id,
        roomId: room.id,
        roomName: room.name,
        roomInvitationCode: room.invitationCode ?? room.id,
        currentState: snapshot.state,
        violatedInvariant: error.violatedInvariant,
      }),
    )
  }
  return Result.ok({
    rehearsalId: rehearsal.id,
    roomId: room.id,
    studentId: rehearsal.studentId,
    roomLifecycleState: room.lifecycleState,
    snapshot,
    rehearsal,
    room,
  })
}

export function getRehearsalLifecycleRecordReadOnlyReason(
  record: RehearsalLifecycleRecord,
) {
  return getRehearsalReadOnlyReason(
    record.roomLifecycleState,
    record.snapshot.state,
  )
}

export function getRehearsalLifecycleRecordConversationEnd(
  record: RehearsalLifecycleRecord,
) {
  return getRehearsalEffectiveConversationEnd(record.snapshot)
}

function resolveRehearsalLifecycleJournalEventType(
  previous: RehearsalLifecycleSnapshot,
  next: RehearsalLifecycleSnapshot,
): RehearsalLifecycleJournalEventType {
  if (next.state !== previous.state) {
    switch (next.state) {
      case REHEARSAL_LIFECYCLE_STATE.READY:
        return REHEARSAL_LIFECYCLE_JOURNAL_EVENT_TYPE.READY
      case REHEARSAL_LIFECYCLE_STATE.CONVERSING:
        return REHEARSAL_LIFECYCLE_JOURNAL_EVENT_TYPE.STARTED
      case REHEARSAL_LIFECYCLE_STATE.COMPLETING:
        return REHEARSAL_LIFECYCLE_JOURNAL_EVENT_TYPE.CONVERSATION_ENDED
      case REHEARSAL_LIFECYCLE_STATE.COMPLETED:
        return REHEARSAL_LIFECYCLE_JOURNAL_EVENT_TYPE.COMPLETED
      case REHEARSAL_LIFECYCLE_STATE.EXPIRED:
        return REHEARSAL_LIFECYCLE_JOURNAL_EVENT_TYPE.EXPIRED
      case REHEARSAL_LIFECYCLE_STATE.ARCHIVED:
        return REHEARSAL_LIFECYCLE_JOURNAL_EVENT_TYPE.ARCHIVED
    }
  }
  return REHEARSAL_LIFECYCLE_JOURNAL_EVENT_TYPE.READY
}

async function appendRehearsalLifecycleJournalEvent(
  transaction: AppDatabaseTransaction,
  record: RehearsalLifecycleRecord,
  eventType: RehearsalLifecycleJournalEventType,
  lifecycleVersion: number,
  occurredAt: Date,
) {
  await transaction
    .insert(rehearsalLifecycleJournalEvents)
    .values({
      id: randomUUID(),
      rehearsalId: record.rehearsalId,
      eventType,
      lifecycleVersion,
      occurredAt,
    })
    .run()
}

/**
 * The single write seam for every Rehearsal state change: it enforces the
 * optimistic lifecycle version, persists the transition timestamps, and appends
 * the journal event inside the caller's transaction.
 */
export async function commitRehearsalLifecycleTransition(
  transaction: AppDatabaseTransaction,
  record: RehearsalLifecycleRecord,
  next: RehearsalLifecycleSnapshot,
  now: Date,
): Promise<
  Result<RehearsalLifecycleRecord, RehearsalLifecycleVersionConflictError>
> {
  if (next.version === record.snapshot.version) return Result.ok(record)
  const row = await transaction
    .update(rehearsals)
    .set({
      lifecycleState: next.state,
      startedAt: next.startedAt,
      conversationEndedAt: next.conversationEndedAt,
      completedAt: next.completedAt,
      expiredAt: next.expiredAt,
      archivedAt: next.archivedAt,
      initialInteractionMode: next.initialInteractionMode,
      lifecycleVersion: next.version,
      updatedAt: now,
    })
    .where(
      and(
        eq(rehearsals.id, record.rehearsalId),
        eq(rehearsals.lifecycleVersion, record.snapshot.version),
      ),
    )
    .returning()
    .get()
  if (!row) {
    return Result.err(
      new RehearsalLifecycleVersionConflictError({
        rehearsalId: record.rehearsalId,
        expectedVersion: record.snapshot.version,
      }),
    )
  }
  await appendRehearsalLifecycleJournalEvent(
    transaction,
    record,
    resolveRehearsalLifecycleJournalEventType(record.snapshot, next),
    next.version,
    now,
  )
  return Result.ok<RehearsalLifecycleRecord>({
    ...record,
    snapshot: next,
    rehearsal: row,
  })
}

export type RehearsalLifecycleLoadError =
  | RehearsalLifecycleSnapshotCorruptedError
  | RehearsalLifecycleVersionConflictError

async function synchronizeRehearsalLifecycleRow(
  transaction: AppDatabaseTransaction,
  rehearsal: RehearsalRow,
  room: RoomRow,
  now: Date,
): Promise<Result<RehearsalLifecycleRecord, RehearsalLifecycleLoadError>> {
  const recordResult = toRehearsalLifecycleRecord(rehearsal, room)
  if (recordResult.isErr()) return recordResult
  const record = recordResult.value
  return commitRehearsalLifecycleTransition(
    transaction,
    record,
    synchronizeRehearsalLifecycle(record.snapshot, now),
    now,
  )
}

/**
 * Loads a Rehearsal and synchronizes its due transitions in the same
 * transaction the caller authorizes the operation in, so no command ever reads
 * a lifecycle state the clock has already invalidated.
 *
 * Ownership is part of the lookup rather than a check on the result: the
 * synchronization writes state transitions and journal rows, and another
 * Student's request must never be able to drive them.
 */
export async function loadSynchronizedRehearsalLifecycleRecord(
  transaction: AppDatabaseTransaction,
  rehearsalId: string,
  studentId: string,
  now: Date,
): Promise<
  Result<RehearsalLifecycleRecord | null, RehearsalLifecycleLoadError>
> {
  const existing = await transaction
    .select({ rehearsal: rehearsals, room: rooms })
    .from(rehearsals)
    .innerJoin(rooms, eq(rooms.id, rehearsals.roomId))
    .where(
      and(eq(rehearsals.id, rehearsalId), eq(rehearsals.studentId, studentId)),
    )
    .get()
  if (!existing) return Result.ok(null)
  return synchronizeRehearsalLifecycleRow(
    transaction,
    existing.rehearsal,
    existing.room,
    now,
  )
}

export async function loadSynchronizedRehearsalLifecycleRecordForStudent(
  transaction: AppDatabaseTransaction,
  roomId: string,
  studentId: string,
  now: Date,
): Promise<
  Result<RehearsalLifecycleRecord | null, RehearsalLifecycleLoadError>
> {
  const existing = await transaction
    .select({ rehearsal: rehearsals, room: rooms })
    .from(rehearsals)
    .innerJoin(rooms, eq(rooms.id, rehearsals.roomId))
    .where(
      and(eq(rehearsals.roomId, roomId), eq(rehearsals.studentId, studentId)),
    )
    .get()
  if (!existing) return Result.ok(null)
  return synchronizeRehearsalLifecycleRow(
    transaction,
    existing.rehearsal,
    existing.room,
    now,
  )
}

/**
 * Room entry creates a Ready Rehearsal. Onboarding consumes no conversation
 * time, so `startedAt` stays null until the Student's explicit Start command.
 */
export async function createReadyRehearsalLifecycleRecord(
  transaction: AppDatabaseTransaction,
  room: RoomRow,
  studentId: string,
  now: Date,
): Promise<
  Result<RehearsalLifecycleRecord, RehearsalLifecycleSnapshotCorruptedError>
> {
  const created = await transaction
    .insert(rehearsals)
    .values({
      id: randomUUID(),
      roomId: room.id,
      studentId,
      lifecycleState: REHEARSAL_LIFECYCLE_STATE.READY,
      readyAt: now,
      lifecycleVersion: 1,
      createdAt: now,
      updatedAt: now,
    })
    .returning()
    .get()
  const recordResult = toRehearsalLifecycleRecord(created, room)
  if (recordResult.isErr()) return recordResult
  await appendRehearsalLifecycleJournalEvent(
    transaction,
    recordResult.value,
    REHEARSAL_LIFECYCLE_JOURNAL_EVENT_TYPE.READY,
    created.lifecycleVersion,
    now,
  )
  return recordResult
}

/**
 * Room archival fanout: every unfinished Rehearsal of the Room becomes Archived
 * in the Room's own archival transaction.
 */
export async function archiveRoomRehearsalLifecycleRecords(
  transaction: AppDatabaseTransaction,
  room: RoomRow,
  now: Date,
): Promise<Result<number, RehearsalLifecycleLoadError>> {
  const rows = await transaction
    .select()
    .from(rehearsals)
    .where(eq(rehearsals.roomId, room.id))
    .all()
  let archivedCount = 0
  for (const row of rows) {
    const recordResult = await synchronizeRehearsalLifecycleRow(
      transaction,
      row,
      room,
      now,
    )
    if (recordResult.isErr()) return recordResult
    const record = recordResult.value
    const archived = archiveUnfinishedRehearsal(record.snapshot, now)
    const commitResult = await commitRehearsalLifecycleTransition(
      transaction,
      record,
      archived,
      now,
    )
    if (commitResult.isErr()) return commitResult
    if (archived.version !== record.snapshot.version) archivedCount += 1
  }
  return Result.ok(archivedCount)
}

/**
 * Materializes time-driven transitions for Rehearsals that receive no traffic.
 * Command correctness still uses loadSynchronizedRehearsalLifecycleRecord;
 * this reconciler exists so reporting and live clients do not require a
 * Student command to observe an elapsed deadline.
 */
export type RehearsalLifecycleReconciliationRefusal = {
  rehearsalId: string
  error: RehearsalLifecycleLoadError
}

export type RehearsalLifecycleReconciliationReport = {
  transitionCount: number
  refusals: RehearsalLifecycleReconciliationRefusal[]
}

/**
 * Synchronizes every Rehearsal, each in its own transaction, so a corrupted
 * record or a version conflict refuses only that Rehearsal and the pass still
 * records every other elapsed deadline.
 */
export async function reconcileOverdueRehearsalLifecycleRecords(
  fastify: FastifyInstance,
  now = currentRehearsalLifecycleInstant(),
): Promise<RehearsalLifecycleReconciliationReport> {
  const candidates = await fastify.db
    .select({ rehearsalId: rehearsals.id })
    .from(rehearsals)
    .all()
  const report: RehearsalLifecycleReconciliationReport = {
    transitionCount: 0,
    refusals: [],
  }
  for (const { rehearsalId } of candidates) {
    const synchronizedResult = await runDatabaseResultTransaction(
      fastify.db,
      async (
        transaction,
      ): Promise<Result<boolean, RehearsalLifecycleLoadError>> => {
        const existing = await transaction
          .select({ rehearsal: rehearsals, room: rooms })
          .from(rehearsals)
          .innerJoin(rooms, eq(rooms.id, rehearsals.roomId))
          .where(eq(rehearsals.id, rehearsalId))
          .get()
        if (!existing) return Result.ok(false)
        const synchronized = await synchronizeRehearsalLifecycleRow(
          transaction,
          existing.rehearsal,
          existing.room,
          now,
        )
        return synchronized.map(
          (record) =>
            record.snapshot.version !== existing.rehearsal.lifecycleVersion,
        )
      },
    )
    if (synchronizedResult.isErr())
      report.refusals.push({ rehearsalId, error: synchronizedResult.error })
    else if (synchronizedResult.value) report.transitionCount += 1
  }
  return report
}

export type RehearsalClockSnapshot = {
  state: RehearsalLifecycleSnapshot['state']
  serverTime: string
  readyAt: string
  startedAt: string | null
  roomDueAt: string
  conversationDurationSeconds: number
  effectiveConversationEndAt: string | null
  /** Seconds of Stakeholder interaction still available, never negative. */
  remainingConversationSeconds: number
  initialInteractionMode: RehearsalInitialInteractionMode | null
  lifecycleVersion: number
}

/**
 * The authoritative clock the browser calibrates its local countdown against.
 * The browser renders the countdown; it never grants interaction from it.
 */
export function buildRehearsalClockSnapshot(
  record: RehearsalLifecycleRecord,
  now: Date,
): RehearsalClockSnapshot {
  const conversationEnd = getRehearsalEffectiveConversationEnd(record.snapshot)
  // Before Start there is no effective end yet, so onboarding previews the time
  // the Student would get. A Rehearsal that ended without ever starting has no
  // time left to preview.
  const availableUntil =
    conversationEnd ??
    (record.snapshot.state === REHEARSAL_LIFECYCLE_STATE.READY
      ? new Date(
          Math.min(
            now.getTime() + record.snapshot.conversationDurationSeconds * 1_000,
            record.snapshot.roomDueAt.getTime(),
          ),
        )
      : now)
  return {
    state: record.snapshot.state,
    serverTime: now.toISOString(),
    readyAt: record.snapshot.readyAt.toISOString(),
    startedAt: record.snapshot.startedAt?.toISOString() ?? null,
    roomDueAt: record.snapshot.roomDueAt.toISOString(),
    conversationDurationSeconds: record.snapshot.conversationDurationSeconds,
    effectiveConversationEndAt: conversationEnd?.toISOString() ?? null,
    remainingConversationSeconds: Math.max(
      0,
      Math.floor((availableUntil.getTime() - now.getTime()) / 1_000),
    ),
    initialInteractionMode: record.snapshot.initialInteractionMode,
    lifecycleVersion: record.snapshot.version,
  }
}

function authorizeExpectedLifecycleVersion(
  record: RehearsalLifecycleRecord,
  expectedLifecycleVersion: number | null,
) {
  return expectedLifecycleVersion === null ||
    expectedLifecycleVersion === record.snapshot.version
    ? Result.ok(record)
    : Result.err(
        new RehearsalLifecycleVersionConflictError({
          rehearsalId: record.rehearsalId,
          expectedVersion: expectedLifecycleVersion,
        }),
      )
}

/**
 * The Student's other Rehearsals that were Conversing, each synchronized to
 * `now` inside the caller's write transaction. Materializing an elapsed clock
 * here (Completing, or Expired at the due date) is what releases the Student
 * before the reconciler gets to it. The write transaction serializes Starts,
 * so two concurrent Starts cannot both see no conversation.
 */
async function loadSynchronizedStudentConversationCandidates(
  transaction: AppDatabaseTransaction,
  studentId: string,
  exceptRehearsalId: string,
  now: Date,
): Promise<Result<RehearsalStudentConversationCandidate[], RehearsalLifecycleLoadError>> {
  const conversing = await transaction
    .select({ rehearsal: rehearsals, room: rooms })
    .from(rehearsals)
    .innerJoin(rooms, eq(rooms.id, rehearsals.roomId))
    .where(
      and(
        eq(rehearsals.studentId, studentId),
        eq(rehearsals.lifecycleState, REHEARSAL_LIFECYCLE_STATE.CONVERSING),
        ne(rehearsals.id, exceptRehearsalId),
      ),
    )
    .all()
  const candidates: RehearsalStudentConversationCandidate[] = []
  for (const row of conversing) {
    const recordResult = await synchronizeRehearsalLifecycleRow(transaction, row.rehearsal, row.room, now)
    if (recordResult.isErr()) return recordResult
    candidates.push({ rehearsalId: recordResult.value.rehearsalId, snapshot: recordResult.value.snapshot })
  }
  return Result.ok(candidates)
}

type RehearsalStartError =
  | RehearsalLifecycleLoadError
  | RehearsalNotFoundError
  | RehearsalCannotBeStartedFromCurrentStateError
  | RehearsalStudentConversationAlreadyActiveError
  | import('../conversations/stakeholder-conversation-error.js').RehearsalMessageIdentityConflictError

/**
 * The Student's explicit Start: it is the only transition to Conversing, it
 * establishes `startedAt`; repeating it is a no-op rather than a new clock.
 */
export async function startPersistedRehearsal(
  fastify: FastifyInstance,
  rehearsalId: string,
  studentId: string,
  command: {
    initialInteractionMode: RehearsalInitialInteractionMode
    expectedLifecycleVersion: number | null
  },
) {
  // A plain transaction on purpose: a refused Start still commits the due
  // transition its synchronization wrote, exactly like an accepted one.
  return runDatabaseWriteTransaction(
    fastify.db,
    async (
      tx,
    ): Promise<Result<RehearsalClockSnapshot, RehearsalStartError>> => {
      const now = currentRehearsalLifecycleInstant()
      const recordResult = await loadSynchronizedRehearsalLifecycleRecord(
        tx,
        rehearsalId,
        studentId,
        now,
      )
      if (recordResult.isErr()) return recordResult
      const record = recordResult.value
      if (!record)
        return Result.err(new RehearsalNotFoundError({ rehearsalId }))
      const versionResult = authorizeExpectedLifecycleVersion(
        record,
        command.expectedLifecycleVersion,
      )
      if (versionResult.isErr()) return versionResult
      const candidatesResult = await loadSynchronizedStudentConversationCandidates(
        tx,
        studentId,
        rehearsalId,
        now,
      )
      if (candidatesResult.isErr()) return candidatesResult
      const startResult = startRehearsal(
        record.snapshot,
        command,
        now,
        candidatesResult.value,
      )
      if (startResult.isErr()) return startResult
      const commitResult = await commitRehearsalLifecycleTransition(
        tx,
        record,
        startResult.value,
        now,
      )
      if (commitResult.isErr()) return commitResult
      if (
        commitResult.value.snapshot.initialInteractionMode ===
        REHEARSAL_INITIAL_INTERACTION_MODE.TEXT
      ) {
        const stakeholder = await tx
          .select()
          .from(roomStakeholders)
          .where(eq(roomStakeholders.roomId, record.roomId))
          .get()
        if (stakeholder) {
          const opening = await appendRehearsalMessageInTransaction(tx, {
            rehearsalId,
            role: REHEARSAL_MESSAGE_ROLE.STAKEHOLDER,
            content: stakeholder.firstMessage,
            modality: REHEARSAL_MESSAGE_MODALITY.TEXT,
            purpose: REHEARSAL_MESSAGE_PURPOSE.OPENING,
            createdAt: now,
          })
          if (opening.isErr()) return opening
        }
      }
      return Result.ok(buildRehearsalClockSnapshot(commitResult.value, now))
    },
  )
}
