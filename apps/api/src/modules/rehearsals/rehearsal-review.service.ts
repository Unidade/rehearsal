import { runDatabaseWriteTransaction } from '../../db/database.js'
import { Result } from 'better-result'
import { asc, eq, inArray } from 'drizzle-orm'
import type { FastifyInstance } from 'fastify'
import type { RehearsalReviewCommand } from '@rehearsal/shared/contracts/review'
import { user } from '../../db/auth.schema.js'
import {
  messages,
  rehearsals,
  rehearsalReviews,
  rooms,
} from '../../db/domain.schema.js'
import { listActivityResponsesForRehearsal } from '../activity-responses/activity-response.repository.js'
import {
  listRoomActivityDefinitions,
  presentStudentRoomActivity,
} from '../activities/activity.repository.js'
import { REHEARSAL_FEEDBACK_JOURNAL_EVENT_TYPE } from '@rehearsal/shared'
import { RehearsalNotFoundInRoomError } from './rehearsal-error.js'
import { appendRehearsalFeedbackJournalEvent } from './rehearsal-feedback-journal.repository.js'

export function presentRehearsalReview(
  row: typeof rehearsalReviews.$inferSelect | null,
) {
  return (
    row && {
      strengths: row.strengths,
      improvements: row.improvements,
      reviewedAt: row.reviewedAt.toISOString(),
      reviewerId: row.reviewerId,
    }
  )
}

export async function listRoomRehearsalEvidence(
  fastify: FastifyInstance,
  roomId: string,
) {
  // The Student presentation omits the correct option; automatic feedback
  // already carries the grade.
  const activities = (
    await listRoomActivityDefinitions(fastify.db, roomId)
  ).map(presentStudentRoomActivity)
  return {
    activities,
    rehearsals: await listRoomRehearsalEvidenceEntries(fastify, roomId),
  }
}

async function listRoomRehearsalEvidenceEntries(
  fastify: FastifyInstance,
  roomId: string,
) {
  const rows = await fastify.db
    .select({ rehearsal: rehearsals, student: user, review: rehearsalReviews })
    .from(rehearsals)
    .innerJoin(user, eq(user.id, rehearsals.studentId))
    .leftJoin(rehearsalReviews, eq(rehearsalReviews.rehearsalId, rehearsals.id))
    .where(eq(rehearsals.roomId, roomId))
    .orderBy(asc(rehearsals.startedAt))
    .all()
  if (!rows.length) return []
  const transcript = await fastify.db
    .select()
    .from(messages)
    .where(
      inArray(
        messages.rehearsalId,
        rows.map(({ rehearsal }) => rehearsal.id),
      ),
    )
    .orderBy(asc(messages.sequence))
    .all()
  return Promise.all(
    rows.map(async ({ rehearsal, student, review }) => ({
      rehearsal: {
        id: rehearsal.id,
        student: { id: student.id, name: student.name, email: student.email },
        review: presentRehearsalReview(review),
        startedAt: rehearsal.startedAt?.toISOString() ?? null,
        completedAt: rehearsal.completedAt?.toISOString() ?? null,
      },
      messages: transcript
        .filter((message) => message.rehearsalId === rehearsal.id)
        .map((message) => ({
          id: message.id,
          role: message.role,
          provenance: message.provenance,
          content: message.content,
          createdAt: message.createdAt.toISOString(),
          modality: message.modality,
          recordingSource: message.recordingSource,
          liveSessionId: message.liveSessionId,
        })),
      activityResponses: await listActivityResponsesForRehearsal(
        fastify.db,
        roomId,
        rehearsal.id,
      ),
    })),
  )
}

export async function recordRehearsalReview(
  fastify: FastifyInstance,
  roomId: string,
  rehearsalId: string,
  input: RehearsalReviewCommand,
  instructorId: string,
) {
  return runDatabaseWriteTransaction(fastify.db, async (transaction) => {
    const rehearsal = await transaction
      .select()
      .from(rehearsals)
      .where(eq(rehearsals.id, rehearsalId))
      .get()
    const room = await transaction
      .select()
      .from(rooms)
      .where(eq(rooms.id, roomId))
      .get()
    if (
      !rehearsal ||
      rehearsal.roomId !== roomId ||
      !room ||
      room.instructorId !== instructorId
    )
      return Result.err(
        new RehearsalNotFoundInRoomError({ rehearsalId, roomId }),
      )
    const values = {
      strengths: input.strengths,
      improvements: input.improvements,
      reviewedAt: new Date(),
      reviewerId: instructorId,
    }
    const review = await transaction
      .insert(rehearsalReviews)
      .values({ rehearsalId, ...values })
      .onConflictDoUpdate({ target: rehearsalReviews.rehearsalId, set: values })
      .returning()
      .get()
    await appendRehearsalFeedbackJournalEvent(
      transaction,
      rehearsalId,
      REHEARSAL_FEEDBACK_JOURNAL_EVENT_TYPE.REHEARSAL_REVIEW_RECORDED,
      values.reviewedAt,
    )
    return Result.ok({ rehearsalId, review: presentRehearsalReview(review) })
  })
}
