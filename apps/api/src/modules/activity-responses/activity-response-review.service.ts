import { Result, TaggedError } from 'better-result'
import { eq } from 'drizzle-orm'
import type { FastifyInstance } from 'fastify'
import {
  ACTIVITY_TYPE,
  FEEDBACK_SOURCE,
  REHEARSAL_FEEDBACK_JOURNAL_EVENT_TYPE,
} from '@rehearsal/shared'
import type { ActivityResponseReviewCommand } from '@rehearsal/shared/contracts/activity-response'
import { runDatabaseResultTransaction } from '../../db/database.js'
import { rooms } from '../../db/domain.schema.js'
import { appendRehearsalFeedbackJournalEvent } from '../rehearsals/rehearsal-feedback-journal.repository.js'
import * as repository from './activity-response.repository.js'

export const ACTIVITY_RESPONSE_REVIEW_ERROR_NAME = {
  NOT_FOUND_IN_ROOM: 'ActivityResponseNotFoundInRoomError',
  GRADED_AUTOMATICALLY: 'ActivityResponseGradedAutomaticallyError',
} as const
export class ActivityResponseNotFoundInRoomError extends TaggedError(
  ACTIVITY_RESPONSE_REVIEW_ERROR_NAME.NOT_FOUND_IN_ROOM,
)<{ activityResponseId: string; roomId: string }> {}
export class ActivityResponseGradedAutomaticallyError extends TaggedError(
  ACTIVITY_RESPONSE_REVIEW_ERROR_NAME.GRADED_AUTOMATICALLY,
)<{ activityResponseId: string }> {}

export async function recordActivityResponseInstructorReview(
  fastify: FastifyInstance,
  roomId: string,
  activityResponseId: string,
  input: ActivityResponseReviewCommand,
  instructorId: string,
) {
  return runDatabaseResultTransaction(fastify.db, async (transaction) => {
    const row = await repository.findActivityResponseInRoom(
      transaction,
      activityResponseId,
      roomId,
    )
    if (!row)
      return Result.err(
        new ActivityResponseNotFoundInRoomError({ activityResponseId, roomId }),
      )
    if (row.activity.type !== ACTIVITY_TYPE.FREE_TEXT)
      return Result.err(
        new ActivityResponseGradedAutomaticallyError({ activityResponseId }),
      )
    if (row.response.revision !== input.expectedRevision)
      return Result.err(
        new repository.ActivityResponseRevisionConflictError({
          activityId: row.activity.id,
          expectedRevision: input.expectedRevision,
          currentRevision: row.response.revision,
        }),
      )
    const room = await transaction
      .select()
      .from(rooms)
      .where(eq(rooms.id, roomId))
      .get()
    if (!room || room.instructorId !== instructorId)
      return Result.err(
        new ActivityResponseNotFoundInRoomError({ activityResponseId, roomId }),
      )
    const assessedAt = new Date()
    const reviewed = await repository.updateActivityResponseFeedback(
      transaction,
      row.response,
      instructorId,
      {
        source: FEEDBACK_SOURCE.INSTRUCTOR,
        judgment: input.judgment,
        message: input.message,
      },
      assessedAt,
    )
    await appendRehearsalFeedbackJournalEvent(
      transaction,
      row.response.rehearsalId,
      REHEARSAL_FEEDBACK_JOURNAL_EVENT_TYPE.ACTIVITY_RESPONSE_REVIEW_RECORDED,
      assessedAt,
    )
    return Result.ok(reviewed)
  })
}
