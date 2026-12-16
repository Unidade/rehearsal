import { and, count, desc, eq, max, sql } from 'drizzle-orm'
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
  getRehearsalReadOnlyReason,
  REHEARSAL_LIFECYCLE_STATE,
  REHEARSAL_READ_ONLY_REASON,
  type RehearsalLifecycleState,
} from '../rehearsals/rehearsal-lifecycle.js'
import {
  currentRehearsalLifecycleInstant,
  projectRehearsalLifecycleState,
} from '../rehearsals/rehearsal-lifecycle.repository.js'
import { resolveRehearsalStudentFeedbackVisibility } from '../rehearsals/rehearsal-student-feedback.js'
import type { RehearsalRoomLifecycleState } from '../rooms/room-lifecycle.js'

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
 * The dashboard status of a Rehearsal for its own Student. Read-only reasons
 * come from `getRehearsalReadOnlyReason`, the rule `enterRoom` applies, so the
 * dashboard never promises an entry the Rehearsal workspace will refuse. An open
 * Rehearsal is split by its phase and the Student's own Evidence: whether the
 * Student has spoken yet, and whether Finalize would still refuse a missing
 * required Activity Response.
 */
export function resolveStudentRehearsalStatus(input: {
  roomLifecycleState: RehearsalRoomLifecycleState
  rehearsalLifecycleState: RehearsalLifecycleState
  studentMessageCount: number
  missingRequiredActivityResponseCount: number
}): StudentRehearsalStatus {
  const readOnlyReason = getRehearsalReadOnlyReason(
    input.roomLifecycleState,
    input.rehearsalLifecycleState,
  )
  switch (readOnlyReason) {
    case REHEARSAL_READ_ONLY_REASON.ARCHIVED:
      return STUDENT_REHEARSAL_STATUS.ARCHIVED
    case REHEARSAL_READ_ONLY_REASON.COMPLETED:
      return STUDENT_REHEARSAL_STATUS.COMPLETED
    case REHEARSAL_READ_ONLY_REASON.EXPIRED:
      return STUDENT_REHEARSAL_STATUS.EXPIRED
    case null:
      break
  }
  if (input.rehearsalLifecycleState === REHEARSAL_LIFECYCLE_STATE.COMPLETING)
    return input.missingRequiredActivityResponseCount > 0
      ? STUDENT_REHEARSAL_STATUS.CONVERSATION_ENDED_ACTIVITY_RESPONSES_PENDING
      : STUDENT_REHEARSAL_STATUS.CONVERSATION_ENDED_READY_TO_FINALIZE
  return input.rehearsalLifecycleState ===
    REHEARSAL_LIFECYCLE_STATE.CONVERSING && input.studentMessageCount > 0
    ? STUDENT_REHEARSAL_STATUS.CONVERSATION_IN_PROGRESS
    : STUDENT_REHEARSAL_STATUS.AWAITING_FIRST_STUDENT_MESSAGE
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

  const now = currentRehearsalLifecycleInstant()
  return Promise.all(
    rows.map(async ({ rehearsal, room }) => {
      const [
        messageRow,
        review,
        activityResponseReview,
        activityTotals,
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
        fastify.db
          .select({
            total: count(),
            answered: count(activityResponses.id),
            missingRequired: sql<number>`count(*) filter (where ${roomActivities.required} and ${activityResponses.id} is null)`,
          })
          .from(roomActivities)
          .leftJoin(
            activityResponses,
            and(
              eq(activityResponses.activityId, roomActivities.id),
              eq(activityResponses.rehearsalId, rehearsal.id),
            ),
          )
          .where(eq(roomActivities.roomId, room.id))
          .get(),
      ])

      const lifecycleState = projectRehearsalLifecycleState(rehearsal, room, now)
      const messageCount = messageRow?.value ?? 0
      const status = resolveStudentRehearsalStatus({
        roomLifecycleState: room.lifecycleState,
        rehearsalLifecycleState: lifecycleState,
        studentMessageCount: messageCount,
        missingRequiredActivityResponseCount:
          activityTotals?.missingRequired ?? 0,
      })
      const feedbackVisible = resolveRehearsalStudentFeedbackVisibility({
        // This dashboard only announces Instructor reviews.
        roomAutomaticFeedbackVisible: undefined,
        readOnlyReason: getRehearsalReadOnlyReason(
          room.lifecycleState,
          lifecycleState,
        ),
      }).instructor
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
        messageCount,
        activityCount: activityTotals?.total ?? 0,
        activityResponseCount: activityTotals?.answered ?? 0,
      }
    }),
  )
}
