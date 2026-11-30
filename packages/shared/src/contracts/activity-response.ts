import { z } from "zod";
import {
  ActivityAnswerSchema,
  ActivityResponseFeedbackSchema,
  ActivityResponseJudgmentSchema,
} from "../types/activity.js";
import { defineDomainHttpErrorResponseSchema } from "./http-error.js";

/** A Student's saved answer to one Room Activity, as the Student sees it. */
export const ActivityResponseSchema = z.object({
  id: z.string(),
  activityId: z.string(),
  rehearsalId: z.string(),
  answer: ActivityAnswerSchema,
  feedback: ActivityResponseFeedbackSchema.extend({
    reviewerId: z.string().nullable(),
    assessedAt: z.iso.datetime(),
  }).nullable(),
  savedAt: z.iso.datetime(),
  revision: z.number().int().positive(),
});
export type ActivityResponse = z.infer<typeof ActivityResponseSchema>;

export const ActivityResponseListSchema = z.array(ActivityResponseSchema);

/** An Activity Response as Rehearsal Evidence, keyed by its Room Activity. */
export const ActivityResponseEvidenceSchema = ActivityResponseSchema;
export type ActivityResponseEvidence = z.infer<
  typeof ActivityResponseEvidenceSchema
>;

export const ActivityResponseSaveCommandSchema = z.strictObject({
  activityId: z.string().min(1),
  answer: ActivityAnswerSchema,
  expectedRevision: z.number().int().positive().nullable().default(null),
});
export type ActivityResponseSaveCommand = z.infer<
  typeof ActivityResponseSaveCommandSchema
>;

export const ActivityResponseReviewPathParametersSchema = z.object({
  roomId: z.string().min(1),
  activityResponseId: z.string().min(1),
});

export const ActivityResponseReviewCommandSchema = z.strictObject({
  judgment: ActivityResponseJudgmentSchema,
  message: z.string().trim().min(1).max(4_000).optional(),
  expectedRevision: z.number().int().positive(),
});
export type ActivityResponseReviewCommand = z.infer<
  typeof ActivityResponseReviewCommandSchema
>;

export const ACTIVITY_RESPONSE_HTTP_ERROR_CODE = {
  ACTIVITY_RESPONSE_ROOM_ACTIVITY_NOT_FOUND:
    "ACTIVITY_RESPONSE_ROOM_ACTIVITY_NOT_FOUND",
  REVISION_CONFLICT: "ACTIVITY_RESPONSE_REVISION_CONFLICT",
} as const;

export const ActivityResponseHttpErrorResponseSchema = z.discriminatedUnion(
  "code",
  [
    defineDomainHttpErrorResponseSchema(
      ACTIVITY_RESPONSE_HTTP_ERROR_CODE.REVISION_CONFLICT,
      {
        activityId: z.string(),
        expectedRevision: z.number().int().nullable(),
        currentRevision: z.number().int().nullable(),
      },
    ),
    defineDomainHttpErrorResponseSchema(
      ACTIVITY_RESPONSE_HTTP_ERROR_CODE.ACTIVITY_RESPONSE_ROOM_ACTIVITY_NOT_FOUND,
      {
        activityId: z.string(),
      },
    ),
  ],
);
export type ActivityResponseHttpErrorResponse = z.infer<
  typeof ActivityResponseHttpErrorResponseSchema
>;
