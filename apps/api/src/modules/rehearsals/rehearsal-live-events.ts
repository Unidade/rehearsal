import { and, asc, eq, gt } from 'drizzle-orm'
import type { FastifyInstance } from 'fastify'
import { Result, TaggedError } from 'better-result'
import {
  rehearsalFeedbackJournalEvents,
  rehearsalLifecycleJournalEvents,
  rehearsals,
  roomLifecycleJournalEvents,
} from '../../db/domain.schema.js'

export type RehearsalLiveEventCursor = {
  roomLifecycleVersion: number
  rehearsalLifecycleVersion: number
  rehearsalFeedbackVersion: number
}

export type RehearsalLiveInvalidation = {
  cursor: RehearsalLiveEventCursor
  reasons: Array<'room_lifecycle_changed' | 'rehearsal_lifecycle_changed' | 'rehearsal_feedback_changed'>
}

export const REHEARSAL_LIVE_ERROR_NAME = {
  STREAM_NOT_FOUND: 'RehearsalLiveStreamNotFoundError',
} as const

export class RehearsalLiveStreamNotFoundError extends TaggedError(REHEARSAL_LIVE_ERROR_NAME.STREAM_NOT_FOUND)<{
  rehearsalId: string
}> {}

export function encodeRehearsalLiveEventCursor(cursor: RehearsalLiveEventCursor) {
  return `${cursor.roomLifecycleVersion}:${cursor.rehearsalLifecycleVersion}:${cursor.rehearsalFeedbackVersion}`
}

/**
 * An unreadable cursor starts from zero, which only replays invalidations. A
 * two-part cursor from a browser that connected before feedback was journaled
 * keeps its lifecycle versions and replays feedback once.
 */
export function parseRehearsalLiveEventCursor(value: string | undefined): RehearsalLiveEventCursor {
  const match = /^(\d+):(\d+)(?::(\d+))?$/.exec(value ?? '')
  if (!match) return { roomLifecycleVersion: 0, rehearsalLifecycleVersion: 0, rehearsalFeedbackVersion: 0 }
  return {
    roomLifecycleVersion: Number(match[1]),
    rehearsalLifecycleVersion: Number(match[2]),
    rehearsalFeedbackVersion: Number(match[3] ?? 0),
  }
}

/**
 * Reads only durable journal rows. The SSE connection is merely a notification
 * channel; reconnecting with an old cursor replays an invalidation, after which
 * the browser refetches the authoritative workspace snapshot.
 */
export async function listRehearsalLiveInvalidations(
  fastify: FastifyInstance,
  rehearsalId: string,
  studentId: string,
  cursor: RehearsalLiveEventCursor,
) {
  const ownedRehearsal = await fastify.db.select({ roomId: rehearsals.roomId }).from(rehearsals)
    .where(and(eq(rehearsals.id, rehearsalId), eq(rehearsals.studentId, studentId))).get()
  if (!ownedRehearsal) return Result.err(new RehearsalLiveStreamNotFoundError({ rehearsalId }))

  const roomLifecycleEvents = await fastify.db.select({ lifecycleVersion: roomLifecycleJournalEvents.lifecycleVersion })
    .from(roomLifecycleJournalEvents)
    .where(and(
      eq(roomLifecycleJournalEvents.roomId, ownedRehearsal.roomId),
      gt(roomLifecycleJournalEvents.lifecycleVersion, cursor.roomLifecycleVersion),
    ))
    .orderBy(asc(roomLifecycleJournalEvents.lifecycleVersion)).all()
  const rehearsalLifecycleEvents = await fastify.db.select({ lifecycleVersion: rehearsalLifecycleJournalEvents.lifecycleVersion })
    .from(rehearsalLifecycleJournalEvents)
    .where(and(
      eq(rehearsalLifecycleJournalEvents.rehearsalId, rehearsalId),
      gt(rehearsalLifecycleJournalEvents.lifecycleVersion, cursor.rehearsalLifecycleVersion),
    ))
    .orderBy(asc(rehearsalLifecycleJournalEvents.lifecycleVersion)).all()
  const rehearsalFeedbackEvents = await fastify.db.select({ feedbackVersion: rehearsalFeedbackJournalEvents.feedbackVersion })
    .from(rehearsalFeedbackJournalEvents)
    .where(and(
      eq(rehearsalFeedbackJournalEvents.rehearsalId, rehearsalId),
      gt(rehearsalFeedbackJournalEvents.feedbackVersion, cursor.rehearsalFeedbackVersion),
    ))
    .orderBy(asc(rehearsalFeedbackJournalEvents.feedbackVersion)).all()

  if (roomLifecycleEvents.length === 0 && rehearsalLifecycleEvents.length === 0 && rehearsalFeedbackEvents.length === 0) return Result.ok<RehearsalLiveInvalidation>({
    cursor,
    reasons: [],
  })
  return Result.ok<RehearsalLiveInvalidation>({
    cursor: {
      roomLifecycleVersion: roomLifecycleEvents.at(-1)?.lifecycleVersion ?? cursor.roomLifecycleVersion,
      rehearsalLifecycleVersion: rehearsalLifecycleEvents.at(-1)?.lifecycleVersion ?? cursor.rehearsalLifecycleVersion,
      rehearsalFeedbackVersion: rehearsalFeedbackEvents.at(-1)?.feedbackVersion ?? cursor.rehearsalFeedbackVersion,
    },
    reasons: [
      ...(roomLifecycleEvents.length > 0 ? ['room_lifecycle_changed' as const] : []),
      ...(rehearsalLifecycleEvents.length > 0 ? ['rehearsal_lifecycle_changed' as const] : []),
      ...(rehearsalFeedbackEvents.length > 0 ? ['rehearsal_feedback_changed' as const] : []),
    ],
  })
}
