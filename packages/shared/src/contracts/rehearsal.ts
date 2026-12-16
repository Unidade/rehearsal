import { z } from "zod";
import { ActivityAnswerSchema, ActivitySchema } from "../types/activity.js";
import { ChatRoleSchema } from "../types/common.js";
import {
  RehearsalMessageModalitySchema,
  RehearsalMessageRecordingSourceSchema,
} from "../types/rehearsal-message.js";
import {
  RehearsalCapabilitySchema,
  RehearsalInitialInteractionModeSchema,
  RehearsalLifecycleStateSchema,
  RehearsalReadOnlyReasonSchema,
  RoomLifecycleStateSchema,
} from "../types/lifecycle.js";
import { ActivityResponseEvidenceSchema } from "./activity-response.js";
import { defineDomainHttpErrorResponseSchema } from "./http-error.js";
import { RehearsalReviewSchema } from "./review.js";

export const RehearsalPathParametersSchema = z.object({
  rehearsalId: z.string().min(1),
});

/** The server's clock for one Rehearsal; the browser only counts it down. */
export const RehearsalClockSchema = z.object({
  state: RehearsalLifecycleStateSchema,
  serverTime: z.iso.datetime(),
  readyAt: z.iso.datetime(),
  startedAt: z.iso.datetime().nullable(),
  roomDueAt: z.iso.datetime(),
  conversationDurationSeconds: z.number().int(),
  effectiveConversationEndAt: z.iso.datetime().nullable(),
  remainingConversationSeconds: z.number().int().nonnegative(),
  initialInteractionMode: RehearsalInitialInteractionModeSchema.nullable(),
  lifecycleVersion: z.number().int(),
});
export type RehearsalClock = z.infer<typeof RehearsalClockSchema>;

/** What the Student may do right now, decided by the API. Null once read-only. */
export const RehearsalInteractionAccessSchema = z.object({
  stakeholderConversationAllowed: z.boolean(),
  activityResponseEditingAllowed: z.boolean(),
  finalizationRequiresConversationEndConfirmation: z.boolean(),
  /** Onboarding is still open and the Student's explicit Start would begin the conversation. */
  rehearsalStartAllowed: z.boolean(),
});
export type RehearsalInteractionAccess = z.infer<
  typeof RehearsalInteractionAccessSchema
>;

export const RehearsalOnboardingSchema = z.object({
  brief: z.object({
    roomName: z.string(),
    stakeholderName: z.string().nullable(),
    stakeholderDescription: z.string().nullable(),
    goals: z.array(
      z.object({
        activityId: z.string(),
        title: z.string(),
        required: z.boolean(),
      }),
    ),
  }),
  assets: z.object({
    avatarModelPath: z.string().nullable(),
    backgroundImagePath: z.string().nullable(),
  }),
  deviceReadiness: z.object({ voiceAvailable: z.boolean() }),
  clock: RehearsalClockSchema,
  interactionAccess: RehearsalInteractionAccessSchema.nullable(),
});
export type RehearsalOnboarding = z.infer<typeof RehearsalOnboardingSchema>;

/** Resolves an Invitation code or a Rehearsal id into the Student's workspace. */
export const RehearsalEntryCommandSchema = z.strictObject({
  key: z.string().trim().min(1),
});
export type RehearsalEntryCommand = z.infer<typeof RehearsalEntryCommandSchema>;

export const RehearsalEntryMessageSchema = z.object({
  id: z.string(),
  role: ChatRoleSchema,
  content: z.string(),
  createdAt: z.iso.datetime(),
  /** The browser's id for a typed Student message; null for every other turn. */
  clientMessageId: z.string().nullable(),
  modality: RehearsalMessageModalitySchema,
  recordingSource: RehearsalMessageRecordingSourceSchema,
  liveSessionId: z.string().nullable(),
});

export const RehearsalEntrySchema = z.object({
  rehearsalId: z.string(),
  workspace: z.object({
    room: z.object({
      id: z.string(),
      name: z.string(),
      instructorId: z.string(),
      lifecycleState: RoomLifecycleStateSchema,
      dueAt: z.iso.datetime().nullable(),
      conversationDurationSeconds: z.number().int().nullable(),
      createdAt: z.iso.datetime(),
      updatedAt: z.iso.datetime(),
    }),
    configuration: z
      .object({
        roomId: z.string(),
        avatarAssetVersionId: z.string(),
        backgroundImagePath: z.string(),
        automaticFeedbackVisible: z.boolean(),
      })
      .nullable(),
    avatar: z
      .object({
        id: z.string(),
        name: z.string(),
        modelPath: z.string(),
        description: z.string().nullable(),
      })
      .nullable(),
    activities: z.array(ActivitySchema),
    rehearsal: z.object({
      id: z.string(),
      roomId: z.string(),
      studentId: z.string(),
      lifecycleState: RehearsalLifecycleStateSchema,
      readyAt: z.iso.datetime(),
      startedAt: z.iso.datetime().nullable(),
      completedAt: z.iso.datetime().nullable(),
      updatedAt: z.iso.datetime(),
    }),
  }),
  onboarding: RehearsalOnboardingSchema,
  messages: z.array(RehearsalEntryMessageSchema),
  activityResponses: z.array(ActivityResponseEvidenceSchema),
  review: RehearsalReviewSchema.nullable(),
  readOnlyReason: RehearsalReadOnlyReasonSchema.nullable(),
});
export type RehearsalEntry = z.infer<typeof RehearsalEntrySchema>;

/** The Student's explicit Start; repeating it returns the established clock. */
export const RehearsalStartCommandSchema = z.strictObject({
  initialInteractionMode: RehearsalInitialInteractionModeSchema,
  expectedLifecycleVersion: z
    .number()
    .int()
    .nonnegative()
    .nullable()
    .default(null),
});
export type RehearsalStartCommand = z.infer<typeof RehearsalStartCommandSchema>;

/** The Student's answer to one Room Activity, submitted only with Finalize. */
export const RehearsalFinalizationAnswerSchema = z.strictObject({
  activityId: z.string().min(1),
  answer: ActivityAnswerSchema,
});
export type RehearsalFinalizationAnswer = z.infer<
  typeof RehearsalFinalizationAnswerSchema
>;

/**
 * Finalize submits every answer with the completion: the server stores them
 * and completes the Rehearsal together, or does neither.
 */
export const RehearsalFinalizationCommandSchema = z.strictObject({
  confirmConversationEnd: z.boolean().default(false),
  answers: z.array(RehearsalFinalizationAnswerSchema),
});
export type RehearsalFinalizationCommand = z.infer<
  typeof RehearsalFinalizationCommandSchema
>;

export const RehearsalFinalizationResultSchema = z.object({
  id: z.string(),
  lifecycleState: RehearsalLifecycleStateSchema,
  completedAt: z.iso.datetime().nullable(),
});
export type RehearsalFinalizationResult = z.infer<
  typeof RehearsalFinalizationResultSchema
>;

export const RehearsalLiveEventQuerySchema = z.object({
  cursor: z.string().optional(),
});

export const REHEARSAL_LIFECYCLE_HTTP_ERROR_CODE = {
  CANNOT_BE_STARTED_FROM_CURRENT_STATE:
    "REHEARSAL_CANNOT_BE_STARTED_FROM_CURRENT_STATE",
  CANNOT_BE_FINALIZED_FROM_CURRENT_STATE:
    "REHEARSAL_CANNOT_BE_FINALIZED_FROM_CURRENT_STATE",
  DUPLICATE_ACTIVITY_ANSWERS: "REHEARSAL_DUPLICATE_ACTIVITY_ANSWERS",
  REQUIRED_ACTIVITY_RESPONSES_MISSING:
    "REHEARSAL_REQUIRED_ACTIVITY_RESPONSES_MISSING",
  ACTIVE_CONVERSATION_FINALIZATION_CONFIRMATION_REQUIRED:
    "REHEARSAL_ACTIVE_CONVERSATION_FINALIZATION_CONFIRMATION_REQUIRED",
  LIFECYCLE_VERSION_CONFLICT: "REHEARSAL_LIFECYCLE_VERSION_CONFLICT",
  INTERACTION_UNAVAILABLE: "REHEARSAL_INTERACTION_UNAVAILABLE",
  CAPABILITY_UNAVAILABLE_IN_CURRENT_STATE:
    "REHEARSAL_CAPABILITY_UNAVAILABLE_IN_CURRENT_STATE",
  LIVE_STREAM_NOT_FOUND: "REHEARSAL_LIVE_STREAM_NOT_FOUND",
  LIFECYCLE_SNAPSHOT_CORRUPTED: "REHEARSAL_LIFECYCLE_SNAPSHOT_CORRUPTED",
  STUDENT_CONVERSATION_ALREADY_ACTIVE:
    "REHEARSAL_STUDENT_CONVERSATION_ALREADY_ACTIVE",
} as const;

const rehearsalCurrentStateDetailFields = {
  currentState: RehearsalLifecycleStateSchema,
};

export const RehearsalLifecycleHttpErrorResponseSchema = z.discriminatedUnion(
  "code",
  [
    defineDomainHttpErrorResponseSchema(
      REHEARSAL_LIFECYCLE_HTTP_ERROR_CODE.CANNOT_BE_STARTED_FROM_CURRENT_STATE,
      rehearsalCurrentStateDetailFields,
    ),
    defineDomainHttpErrorResponseSchema(
      REHEARSAL_LIFECYCLE_HTTP_ERROR_CODE.CANNOT_BE_FINALIZED_FROM_CURRENT_STATE,
      rehearsalCurrentStateDetailFields,
    ),
    defineDomainHttpErrorResponseSchema(
      REHEARSAL_LIFECYCLE_HTTP_ERROR_CODE.DUPLICATE_ACTIVITY_ANSWERS,
      { activityIds: z.array(z.string()) },
    ),
    defineDomainHttpErrorResponseSchema(
      REHEARSAL_LIFECYCLE_HTTP_ERROR_CODE.REQUIRED_ACTIVITY_RESPONSES_MISSING,
      {
        missingActivityIds: z.array(z.string()),
      },
    ),
    defineDomainHttpErrorResponseSchema(
      REHEARSAL_LIFECYCLE_HTTP_ERROR_CODE.ACTIVE_CONVERSATION_FINALIZATION_CONFIRMATION_REQUIRED,
      { confirmationRequired: z.literal(true) },
    ),
    defineDomainHttpErrorResponseSchema(
      REHEARSAL_LIFECYCLE_HTTP_ERROR_CODE.LIFECYCLE_VERSION_CONFLICT,
      {
        rehearsalId: z.string(),
        expectedVersion: z.number().int(),
      },
    ),
    defineDomainHttpErrorResponseSchema(
      REHEARSAL_LIFECYCLE_HTTP_ERROR_CODE.INTERACTION_UNAVAILABLE,
      {
        reason: RehearsalReadOnlyReasonSchema,
      },
    ),
    defineDomainHttpErrorResponseSchema(
      REHEARSAL_LIFECYCLE_HTTP_ERROR_CODE.CAPABILITY_UNAVAILABLE_IN_CURRENT_STATE,
      {
        capability: RehearsalCapabilitySchema,
        currentState: RehearsalLifecycleStateSchema,
      },
    ),
    defineDomainHttpErrorResponseSchema(
      REHEARSAL_LIFECYCLE_HTTP_ERROR_CODE.LIVE_STREAM_NOT_FOUND,
      {
        rehearsalId: z.string(),
      },
    ),
    defineDomainHttpErrorResponseSchema(
      REHEARSAL_LIFECYCLE_HTTP_ERROR_CODE.LIFECYCLE_SNAPSHOT_CORRUPTED,
      {
        rehearsalId: z.string(),
        roomId: z.string(),
        /** Identifies the Room a Student has to quote to their Instructor. */
        roomName: z.string(),
        roomInvitationCode: z.string(),
        currentState: RehearsalLifecycleStateSchema,
        violatedInvariant: z.string(),
      },
    ),
    defineDomainHttpErrorResponseSchema(
      REHEARSAL_LIFECYCLE_HTTP_ERROR_CODE.STUDENT_CONVERSATION_ALREADY_ACTIVE,
      {
        /** The Student's own Rehearsal that is still Conversing. */
        activeRehearsalId: z.string(),
      },
    ),
  ],
);
export type RehearsalLifecycleHttpErrorResponse = z.infer<
  typeof RehearsalLifecycleHttpErrorResponseSchema
>;
