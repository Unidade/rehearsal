import { and, count, desc, eq, max } from 'drizzle-orm'
import type { FastifyInstance } from 'fastify'
import {
  FEEDBACK_SOURCE,
  REHEARSAL_MESSAGE_ROLE,
  STUDENT_REHEARSAL_STATUS,
  type StudentRehearsalStatus,
} from '@rehearsal/shared'
import {
  activityResponseAssessments,
  activityResponses,
  messages,
  rehearsals,
  roomActivities,
  rooms,
  rehearsalReviews,
} from '../../db/domain.schema.js'
import {
  REHEARSAL_LIFECYCLE_STATE,
  type RehearsalLifecycleState,
} from '../rehearsals/rehearsal-lifecycle.js'

export type StudentRehearsalSummary = {
  rehearsalId: string
  roomId: string
  roomName: string
  status: StudentRehearsalStatus
  startedAt: string | null
  completedAt: string | null
  dueAt: string | null
  reviewedAt: string | null
  activityResponsesReviewedAt: string | null
  messageCount: number
  activityCount: number
  activityResponseCount: number
}

/**
 * Read-only status of a Rehearsal for its own Student. Archival and expiry win
 * over completion the same way `enterRoom` decides `readOnlyReason`, so the
 * dashboard never promises an entry the Rehearsal workspace will refuse.
 */
function resolveStudentRehearsalStatus(
  lifecycleState: RehearsalLifecycleState,
): StudentRehearsalStatus {
  switch (lifecycleState) {
    case REHEARSAL_LIFECYCLE_STATE.COMPLETED:
      return STUDENT_REHEARSAL_STATUS.COMPLETED
    case REHEARSAL_LIFECYCLE_STATE.EXPIRED:
      return STUDENT_REHEARSAL_STATUS.EXPIRED
    case REHEARSAL_LIFECYCLE_STATE.ARCHIVED:
      return STUDENT_REHEARSAL_STATUS.ARCHIVED
    case REHEARSAL_LIFECYCLE_STATE.READY:
    case REHEARSAL_LIFECYCLE_STATE.CONVERSING:
    case REHEARSAL_LIFECYCLE_STATE.COMPLETING:
      return STUDENT_REHEARSAL_STATUS.IN_PROGRESS
  }
}

export async function listStudentRehearsals(
  fastify: FastifyInstance,
  studentId: string,
): Promise<StudentRehearsalSummary[]> {
  const rows = await fastify.db
    .select({ rehearsal: rehearsals, room: rooms })
    .from(rehearsals)
    .innerJoin(rooms, eq(rooms.id, rehearsals.roomId))
    .where(eq(rehearsals.studentId, studentId))
    .orderBy(desc(rehearsals.startedAt))

  return Promise.all(
    rows.map(async ({ rehearsal, room }) => {
      const [
        messageRow,
        activityResponseRow,
        activityRow,
        review,
        activityResponseReview,
      ] = await Promise.all([
        fastify.db
          .select({ value: count() })
          .from(messages)
          .where(
            and(
              eq(messages.rehearsalId, rehearsal.id),
              eq(messages.role, REHEARSAL_MESSAGE_ROLE.STUDENT),
            ),
          )
          .get(),
        fastify.db
          .select({ value: count() })
          .from(activityResponses)
          .where(eq(activityResponses.rehearsalId, rehearsal.id))
          .get(),
        fastify.db
          .select({ value: count() })
          .from(roomActivities)
          .where(eq(roomActivities.roomId, room.id))
          .get(),
        fastify.db
          .select()
          .from(rehearsalReviews)
          .where(eq(rehearsalReviews.rehearsalId, rehearsal.id))
          .get(),
        fastify.db
          .select({ assessedAt: max(activityResponseAssessments.assessedAt) })
          .from(activityResponseAssessments)
          .innerJoin(
            activityResponses,
            eq(
              activityResponses.id,
              activityResponseAssessments.activityResponseId,
            ),
          )
          .where(
            and(
              eq(activityResponses.rehearsalId, rehearsal.id),
              eq(
                activityResponseAssessments.source,
                FEEDBACK_SOURCE.INSTRUCTOR,
              ),
            ),
          )
          .get(),
      ])

      const status = resolveStudentRehearsalStatus(rehearsal.lifecycleState)
      const feedbackVisible = status !== STUDENT_REHEARSAL_STATUS.IN_PROGRESS
      return {
        rehearsalId: rehearsal.id,
        roomId: room.id,
        roomName: room.name,
        status,
        startedAt: rehearsal.startedAt?.toISOString() ?? null,
        completedAt: rehearsal.completedAt?.toISOString() ?? null,
        dueAt: room.dueAt?.toISOString() ?? null,
        // Feedback reaches the Student only once the Rehearsal is read-only, so
        // the dashboard never announces feedback the workspace would hide.
        reviewedAt: feedbackVisible
          ? (review?.reviewedAt.toISOString() ?? null)
          : null,
        activityResponsesReviewedAt: feedbackVisible
          ? (activityResponseReview?.assessedAt?.toISOString() ?? null)
          : null,
        messageCount: messageRow?.value ?? 0,
        activityCount: activityRow?.value ?? 0,
        activityResponseCount: activityResponseRow?.value ?? 0,
      }
    }),
  )
}
