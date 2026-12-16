import { randomUUID } from 'node:crypto'
import { and, asc, eq } from 'drizzle-orm'
import { TaggedError } from 'better-result'
import {
  ACTIVITY_TYPE,
  ActivityAnswerSchema,
  type ActivityAnswer,
  type ActivityResponseFeedback,
} from '@rehearsal/shared'
import type { AppDatabase, AppDatabaseTransaction } from '../../db/database.js'
import {
  activityResponseAssessments,
  activityResponses,
  rehearsals,
  roomActivities,
} from '../../db/domain.schema.js'
import type { ActivityResolution } from '../activities/activity-registry.js'

export const ACTIVITY_RESPONSE_ERROR_NAME = {
  ROOM_ACTIVITY_NOT_FOUND: 'ActivityResponseRoomActivityNotFoundError',
  REVISION_CONFLICT: 'ActivityResponseRevisionConflictError',
} as const
export class ActivityResponseRoomActivityNotFoundError extends TaggedError(
  ACTIVITY_RESPONSE_ERROR_NAME.ROOM_ACTIVITY_NOT_FOUND,
)<{ activityId: string }> {}
export class ActivityResponseRevisionConflictError extends TaggedError(
  ACTIVITY_RESPONSE_ERROR_NAME.REVISION_CONFLICT,
)<{
  activityId: string
  expectedRevision: number | null
  currentRevision: number | null
}> {}

type ActivityResponseDatabase = AppDatabase | AppDatabaseTransaction
export function presentActivityResponse(
  row: typeof activityResponses.$inferSelect,
  assessment: typeof activityResponseAssessments.$inferSelect | null,
) {
  return {
    id: row.id,
    activityId: row.activityId,
    rehearsalId: row.rehearsalId,
    revision: row.revision,
    answer: ActivityAnswerSchema.parse(
      row.textValue !== null
        ? { type: ACTIVITY_TYPE.FREE_TEXT, value: row.textValue }
        : { type: ACTIVITY_TYPE.SINGLE_CHOICE, optionId: row.selectedOptionId },
    ),
    feedback: assessment && {
      judgment: assessment.judgment,
      source: assessment.source,
      message: assessment.message ?? undefined,
      reviewerId: assessment.reviewerId,
      assessedAt: assessment.assessedAt.toISOString(),
    },
    savedAt: row.savedAt.toISOString(),
  }
}

export async function listActivityResponsesForRehearsal(
  database: ActivityResponseDatabase,
  roomId: string,
  rehearsalId: string,
) {
  const rows = await database
    .select({
      response: activityResponses,
      assessment: activityResponseAssessments,
    })
    .from(activityResponses)
    .innerJoin(
      roomActivities,
      eq(roomActivities.id, activityResponses.activityId),
    )
    .leftJoin(
      activityResponseAssessments,
      eq(activityResponseAssessments.activityResponseId, activityResponses.id),
    )
    .where(
      and(
        eq(roomActivities.roomId, roomId),
        eq(activityResponses.rehearsalId, rehearsalId),
      ),
    )
    .orderBy(asc(roomActivities.position))
    .all()
  return rows.map(({ response, assessment }) =>
    presentActivityResponse(response, assessment),
  )
}

/**
 * Stores one answer submitted by Finalize at its first and only Student
 * revision, with its automatic assessment when the Activity grades itself.
 * Later revisions belong to Instructor review alone.
 */
export async function insertSubmittedActivityResponse(
  transaction: AppDatabaseTransaction,
  input: {
    activityId: string
    rehearsalId: string
    answer: ActivityAnswer
    resolution: ActivityResolution
    now: Date
  },
) {
  const row = await transaction
    .insert(activityResponses)
    .values({
      id: randomUUID(),
      rehearsalId: input.rehearsalId,
      activityId: input.activityId,
      textValue:
        input.answer.type === ACTIVITY_TYPE.FREE_TEXT
          ? input.answer.value
          : null,
      selectedOptionId:
        input.answer.type === ACTIVITY_TYPE.SINGLE_CHOICE
          ? input.answer.optionId
          : null,
      revision: 1,
      savedAt: input.now,
    })
    .returning()
    .get()
  const feedback = input.resolution.feedback
  if (feedback)
    await transaction
      .insert(activityResponseAssessments)
      .values({
        activityResponseId: row.id,
        responseRevision: row.revision,
        source: feedback.source,
        judgment: feedback.judgment,
        message: feedback.message,
        reviewerId: null,
        assessedAt: input.now,
      })
      .run()
}

export async function findActivityResponseInRoom(
  database: ActivityResponseDatabase,
  activityResponseId: string,
  roomId: string,
) {
  return database
    .select({
      response: activityResponses,
      activity: roomActivities,
      rehearsal: rehearsals,
    })
    .from(activityResponses)
    .innerJoin(
      roomActivities,
      eq(roomActivities.id, activityResponses.activityId),
    )
    .innerJoin(rehearsals, eq(rehearsals.id, activityResponses.rehearsalId))
    .where(
      and(
        eq(activityResponses.id, activityResponseId),
        eq(roomActivities.roomId, roomId),
      ),
    )
    .get()
}

export async function updateActivityResponseFeedback(
  transaction: AppDatabaseTransaction,
  row: typeof activityResponses.$inferSelect,
  reviewerId: string,
  feedback: ActivityResponseFeedback,
  now: Date,
) {
  const values = {
    responseRevision: row.revision,
    source: feedback.source,
    judgment: feedback.judgment,
    message: feedback.message ?? null,
    reviewerId,
    assessedAt: now,
  }
  const assessment = await transaction
    .insert(activityResponseAssessments)
    .values({ activityResponseId: row.id, ...values })
    .onConflictDoUpdate({
      target: activityResponseAssessments.activityResponseId,
      set: values,
    })
    .returning()
    .get()
  return presentActivityResponse(row, assessment)
}
