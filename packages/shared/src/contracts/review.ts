import { z } from "zod";
import {
  RehearsalMessageProvenanceSchema,
  RehearsalMessageRoleSchema,
  RehearsalMessageModalitySchema,
  RehearsalMessageRecordingSourceSchema,
} from "../types/rehearsal-message.js";
import { ActivitySchema } from "../types/activity.js";
import { ActivityResponseEvidenceSchema } from "./activity-response.js";

/** The Instructor's review of a whole conversation: qualitative only, no score. */
export const RehearsalReviewSchema = z.object({
  strengths: z.string().nullable(),
  improvements: z.string().nullable(),
  reviewedAt: z.iso.datetime(),
  reviewerId: z.string(),
});
export type RehearsalReview = z.infer<typeof RehearsalReviewSchema>;

export const RoomEvidencePathParametersSchema = z.object({
  roomId: z.string().min(1),
});

export const RehearsalReviewPathParametersSchema = z.object({
  roomId: z.string().min(1),
  rehearsalId: z.string().min(1),
});

export const RehearsalReviewCommandSchema = z
  .strictObject({
    strengths: z.string().trim().min(1).max(8_000).nullable().default(null),
    improvements: z.string().trim().min(1).max(8_000).nullable().default(null),
  })
  .refine(
    (command) => command.strengths !== null || command.improvements !== null,
    {
      message: "provide strengths or improvements",
    },
  );
export type RehearsalReviewCommand = z.infer<
  typeof RehearsalReviewCommandSchema
>;

export const RehearsalReviewResultSchema = z.object({
  rehearsalId: z.string(),
  review: RehearsalReviewSchema.nullable(),
});
export type RehearsalReviewResult = z.infer<typeof RehearsalReviewResultSchema>;

export const RehearsalEvidenceMessageSchema = z.object({
  id: z.string(),
  role: RehearsalMessageRoleSchema,
  provenance: RehearsalMessageProvenanceSchema,
  content: z.string(),
  createdAt: z.iso.datetime(),
  modality: RehearsalMessageModalitySchema,
  recordingSource: RehearsalMessageRecordingSourceSchema,
  liveSessionId: z.string().nullable(),
});
export type RehearsalEvidenceMessage = z.infer<
  typeof RehearsalEvidenceMessageSchema
>;

/** Everything an Instructor grades one Rehearsal on. */
export const RehearsalEvidenceSchema = z.object({
  rehearsal: z.object({
    id: z.string(),
    student: z.object({ id: z.string(), name: z.string(), email: z.string() }),
    review: RehearsalReviewSchema.nullable(),
    startedAt: z.iso.datetime().nullable(),
    completedAt: z.iso.datetime().nullable(),
  }),
  messages: z.array(RehearsalEvidenceMessageSchema),
  activityResponses: z.array(ActivityResponseEvidenceSchema),
});
export type RehearsalEvidence = z.infer<typeof RehearsalEvidenceSchema>;

/**
 * A Room's Evidence: its Activities, without grading rules, so a reviewer
 * reads each response against its prompt and chosen option label, and every
 * Rehearsal produced in it.
 */
export const RoomEvidenceSchema = z.object({
  activities: z.array(ActivitySchema),
  rehearsals: z.array(RehearsalEvidenceSchema),
});
