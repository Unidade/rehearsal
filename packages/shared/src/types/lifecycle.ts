import { z } from "zod";

export function getConstantEnumerationValues<ConstantEnumeration extends Record<string, string>>(
	constantEnumeration: ConstantEnumeration,
) {
	return Object.values(constantEnumeration) as [
		ConstantEnumeration[keyof ConstantEnumeration],
		...ConstantEnumeration[keyof ConstantEnumeration][],
	];
}

export const ROOM_LIFECYCLE_STATE = {
	DRAFT: "draft",
	PUBLISHED: "published",
	ARCHIVED: "archived",
} as const;

export const REHEARSAL_LIFECYCLE_STATE = {
	READY: "ready",
	CONVERSING: "conversing",
	COMPLETING: "completing",
	COMPLETED: "completed",
	EXPIRED: "expired",
	ARCHIVED: "archived",
} as const;

export const REHEARSAL_READ_ONLY_REASON = {
	ARCHIVED: REHEARSAL_LIFECYCLE_STATE.ARCHIVED,
	COMPLETED: REHEARSAL_LIFECYCLE_STATE.COMPLETED,
	EXPIRED: REHEARSAL_LIFECYCLE_STATE.EXPIRED,
} as const;

export const REHEARSAL_INITIAL_INTERACTION_MODE = {
	TEXT: "text",
	VOICE: "voice",
} as const;

export const REHEARSAL_LIFECYCLE_JOURNAL_EVENT_TYPE = {
	READY: "rehearsal_ready",
	STARTED: "rehearsal_started",
	CONVERSATION_ENDED: "rehearsal_conversation_ended",
	COMPLETED: "rehearsal_completed",
	EXPIRED: "rehearsal_expired",
	ARCHIVED: "rehearsal_archived",
} as const;

/** Instructor feedback writes that invalidate the Student's open workspace. */
export const REHEARSAL_FEEDBACK_JOURNAL_EVENT_TYPE = {
	REHEARSAL_REVIEW_RECORDED: "rehearsal_review_recorded",
	ACTIVITY_RESPONSE_REVIEW_RECORDED: "activity_response_review_recorded",
} as const;
export type RehearsalFeedbackJournalEventType =
	(typeof REHEARSAL_FEEDBACK_JOURNAL_EVENT_TYPE)[keyof typeof REHEARSAL_FEEDBACK_JOURNAL_EVENT_TYPE];

export const ROOM_LIFECYCLE_JOURNAL_EVENT_TYPE = {
	PUBLISHED: "room_published",
	DUE_DATE_EXTENDED: "room_due_date_extended",
	ARCHIVED: "room_archived",
} as const;

/**
 * What the Student's dashboard says about one Rehearsal. The API derives it from
 * the Rehearsal and Room lifecycle plus the Student's own Evidence counts; the
 * browser only presents it.
 */
export const STUDENT_REHEARSAL_STATUS = {
	/** Ready, or Conversing before the Student has sent a single message. */
	AWAITING_FIRST_STUDENT_MESSAGE: "awaiting_first_student_message",
	/** Conversing with at least one Student message: the interview resumes. */
	CONVERSATION_IN_PROGRESS: "conversation_in_progress",
	/** Conversation time is over and a required Activity is still unanswered. */
	CONVERSATION_ENDED_ACTIVITY_RESPONSES_PENDING: "conversation_ended_activity_responses_pending",
	/** Conversation time is over and every required Activity is answered. */
	CONVERSATION_ENDED_READY_TO_FINALIZE: "conversation_ended_ready_to_finalize",
	COMPLETED: REHEARSAL_LIFECYCLE_STATE.COMPLETED,
	EXPIRED: REHEARSAL_LIFECYCLE_STATE.EXPIRED,
	ARCHIVED: REHEARSAL_LIFECYCLE_STATE.ARCHIVED,
} as const;

/** What a Rehearsal phase may permit; the API decides which phase permits which. */
export const REHEARSAL_CAPABILITY = {
	STAKEHOLDER_CONVERSATION: "stakeholder_conversation",
	ACTIVITY_RESPONSE: "activity_response",
} as const;

/** An Instructor command on a Room; the API lists which ones the Room's state permits. */
export const ROOM_COMMAND = {
	EDIT_DRAFT: "editDraft",
	PUBLISH: "publish",
	EXTEND_DUE_DATE: "extendDueDate",
	ARCHIVE: "archive",
	DUPLICATE: "duplicate",
	DELETE: "delete",
} as const;

/** What a Draft Room still lacks before it can be published. */
export const ROOM_PUBLICATION_REQUIREMENT = {
	AUTHORING_TIMEZONE: "authoringTimezone",
	CONVERSATION_DURATION: "conversationDuration",
	DUE_DATE: "dueDate",
	EXPERIENCE: "experience",
} as const;

export const RoomLifecycleStateSchema = z.enum(ROOM_LIFECYCLE_STATE);
export const RehearsalLifecycleStateSchema = z.enum(REHEARSAL_LIFECYCLE_STATE);
export const RehearsalReadOnlyReasonSchema = z.enum(REHEARSAL_READ_ONLY_REASON);
export const RehearsalInitialInteractionModeSchema = z.enum(REHEARSAL_INITIAL_INTERACTION_MODE);
export const StudentRehearsalStatusSchema = z.enum(STUDENT_REHEARSAL_STATUS);
export const RehearsalLifecycleJournalEventTypeSchema = z.enum(REHEARSAL_LIFECYCLE_JOURNAL_EVENT_TYPE);
export const RoomLifecycleJournalEventTypeSchema = z.enum(ROOM_LIFECYCLE_JOURNAL_EVENT_TYPE);
export const RehearsalCapabilitySchema = z.enum(REHEARSAL_CAPABILITY);
export const RoomPublicationRequirementSchema = z.enum(ROOM_PUBLICATION_REQUIREMENT);
export const RoomCommandSchema = z.enum(ROOM_COMMAND);

export type RoomLifecycleState = z.infer<typeof RoomLifecycleStateSchema>;
export type RehearsalLifecycleState = z.infer<typeof RehearsalLifecycleStateSchema>;
export type RehearsalReadOnlyReason = z.infer<typeof RehearsalReadOnlyReasonSchema> | null;
export type RehearsalInitialInteractionMode = z.infer<typeof RehearsalInitialInteractionModeSchema>;
export type StudentRehearsalStatus = z.infer<typeof StudentRehearsalStatusSchema>;
export type RehearsalLifecycleJournalEventType = z.infer<typeof RehearsalLifecycleJournalEventTypeSchema>;
export type RoomLifecycleJournalEventType = z.infer<typeof RoomLifecycleJournalEventTypeSchema>;
export type RehearsalCapability = z.infer<typeof RehearsalCapabilitySchema>;
export type RoomPublicationRequirement = z.infer<typeof RoomPublicationRequirementSchema>;
export type RoomCommand = z.infer<typeof RoomCommandSchema>;
