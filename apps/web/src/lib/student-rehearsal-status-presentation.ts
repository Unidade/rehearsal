import {
	STUDENT_REHEARSAL_STATUS,
	type StudentRehearsalStatus,
} from "@rehearsal/shared";
import type { StudentPageToken } from "@/localization/dictionaries/student";
import { REHEARSAL_WORKSPACE_VIEW } from "@/lib/rehearsal-workspace-view";

/** Where a Rehearsal card sits on the Student dashboard. */
export const STUDENT_DASHBOARD_SECTION = {
	CONTINUE: "continue",
	HISTORY: "history",
} as const;
export type StudentDashboardSection =
	(typeof STUDENT_DASHBOARD_SECTION)[keyof typeof STUDENT_DASHBOARD_SECTION];

export type StudentRehearsalStatusPresentation = {
	dashboardSection: StudentDashboardSection;
	badgeClassName: string;
	labelToken: StudentPageToken;
	hintToken: StudentPageToken;
	actionLabelToken: StudentPageToken;
	/** The workspace view the card's action opens; the default view when absent. */
	workspaceView?: typeof REHEARSAL_WORKSPACE_VIEW.ACTIVITIES;
};

const STUDENT_REHEARSAL_OPEN_BADGE_CLASS_NAME =
	"border-primary/30 bg-primary/10 text-primary";

/**
 * How the dashboard presents each server-derived status. The API decides the
 * status; this table only chooses copy, styling, and the card's destination.
 */
export const STUDENT_REHEARSAL_STATUS_PRESENTATION = {
	[STUDENT_REHEARSAL_STATUS.AWAITING_FIRST_STUDENT_MESSAGE]: {
		dashboardSection: STUDENT_DASHBOARD_SECTION.CONTINUE,
		badgeClassName: "border-border bg-muted text-foreground",
		labelToken: "studentRehearsalStatusAwaitingFirstStudentMessageLabel",
		hintToken: "studentRehearsalStatusAwaitingFirstStudentMessageHint",
		actionLabelToken:
			"studentRehearsalStatusAwaitingFirstStudentMessageActionLabel",
	},
	[STUDENT_REHEARSAL_STATUS.CONVERSATION_IN_PROGRESS]: {
		dashboardSection: STUDENT_DASHBOARD_SECTION.CONTINUE,
		badgeClassName: STUDENT_REHEARSAL_OPEN_BADGE_CLASS_NAME,
		labelToken: "studentRehearsalStatusConversationInProgressLabel",
		hintToken: "studentRehearsalStatusConversationInProgressHint",
		actionLabelToken: "studentRehearsalStatusConversationInProgressActionLabel",
	},
	[STUDENT_REHEARSAL_STATUS.CONVERSATION_ENDED_ACTIVITY_RESPONSES_PENDING]: {
		dashboardSection: STUDENT_DASHBOARD_SECTION.CONTINUE,
		badgeClassName: "border-amber-600/30 bg-amber-600/10 text-amber-700",
		labelToken:
			"studentRehearsalStatusConversationEndedActivityResponsesPendingLabel",
		hintToken:
			"studentRehearsalStatusConversationEndedActivityResponsesPendingHint",
		actionLabelToken:
			"studentRehearsalStatusConversationEndedActivityResponsesPendingActionLabel",
		workspaceView: REHEARSAL_WORKSPACE_VIEW.ACTIVITIES,
	},
	[STUDENT_REHEARSAL_STATUS.CONVERSATION_ENDED_READY_TO_FINALIZE]: {
		dashboardSection: STUDENT_DASHBOARD_SECTION.CONTINUE,
		badgeClassName: STUDENT_REHEARSAL_OPEN_BADGE_CLASS_NAME,
		labelToken: "studentRehearsalStatusConversationEndedReadyToFinalizeLabel",
		hintToken: "studentRehearsalStatusConversationEndedReadyToFinalizeHint",
		actionLabelToken:
			"studentRehearsalStatusConversationEndedReadyToFinalizeActionLabel",
		workspaceView: REHEARSAL_WORKSPACE_VIEW.ACTIVITIES,
	},
	[STUDENT_REHEARSAL_STATUS.COMPLETED]: {
		dashboardSection: STUDENT_DASHBOARD_SECTION.HISTORY,
		badgeClassName: "border-emerald-600/30 bg-emerald-600/10 text-emerald-700",
		labelToken: "studentRehearsalStatusCompletedLabel",
		hintToken: "studentRehearsalStatusCompletedHint",
		actionLabelToken: "studentRehearsalStatusReadOnlyActionLabel",
	},
	[STUDENT_REHEARSAL_STATUS.EXPIRED]: {
		dashboardSection: STUDENT_DASHBOARD_SECTION.HISTORY,
		badgeClassName: "border-amber-600/30 bg-amber-600/10 text-amber-700",
		labelToken: "studentRehearsalStatusExpiredLabel",
		hintToken: "studentRehearsalStatusExpiredHint",
		actionLabelToken: "studentRehearsalStatusReadOnlyActionLabel",
	},
	[STUDENT_REHEARSAL_STATUS.ARCHIVED]: {
		dashboardSection: STUDENT_DASHBOARD_SECTION.HISTORY,
		badgeClassName: "border-border bg-muted text-muted-foreground",
		labelToken: "studentRehearsalStatusArchivedLabel",
		hintToken: "studentRehearsalStatusArchivedHint",
		actionLabelToken: "studentRehearsalStatusReadOnlyActionLabel",
	},
} satisfies Record<StudentRehearsalStatus, StudentRehearsalStatusPresentation>;

export function presentStudentRehearsalStatus(
	status: StudentRehearsalStatus,
): StudentRehearsalStatusPresentation {
	return STUDENT_REHEARSAL_STATUS_PRESENTATION[status];
}
