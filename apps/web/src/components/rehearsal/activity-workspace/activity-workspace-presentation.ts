import { SUBMISSION_JUDGMENT } from "@rehearsal/shared";
import {
	REHEARSAL_ACTIVITY_DRAFT_STATUS,
	type RehearsalActivityDraftStatus,
} from "@/lib/rehearsal-activity-workspace";

/** Shared by the answer footer and the activity navigator. */
export const REHEARSAL_ACTIVITY_DRAFT_STATUS_PRESENTATION = {
	[REHEARSAL_ACTIVITY_DRAFT_STATUS.UNANSWERED]: {
		label: "Sem resposta",
		tone: "idle",
	},
	[REHEARSAL_ACTIVITY_DRAFT_STATUS.STORED_ON_DEVICE]: {
		label: "Só nesta aba",
		tone: "answered",
	},
	[REHEARSAL_ACTIVITY_DRAFT_STATUS.PAGE_ONLY]: {
		label: "Resposta só nesta página",
		tone: "attention",
	},
	[REHEARSAL_ACTIVITY_DRAFT_STATUS.ALREADY_SENT]: {
		label: "Resposta já enviada",
		tone: "done",
	},
} satisfies Record<
	RehearsalActivityDraftStatus,
	{ label: string; tone: RehearsalActivityStatusTone }
>;

export type RehearsalActivityStatusTone =
	| "idle"
	| "answered"
	| "done"
	| "attention"
	| "missing"
	| "correct"
	| "partial"
	| "incorrect";

/** The dot each tone draws in the navigator and beside the answer. */
export const REHEARSAL_ACTIVITY_STATUS_TONE_DOT = {
	idle: "border border-muted-foreground/50 bg-transparent",
	answered: "bg-primary",
	done: "bg-emerald-500",
	attention: "bg-amber-500",
	missing: "bg-destructive",
	correct: "bg-emerald-500",
	partial: "bg-amber-500",
	incorrect: "bg-destructive",
} satisfies Record<RehearsalActivityStatusTone, string>;

/** A verdict replaces the draft status once feedback is visible. */
export const REHEARSAL_ACTIVITY_JUDGMENT_TONE = {
	[SUBMISSION_JUDGMENT.CORRECT]: { tone: "correct", label: "Correta" },
	[SUBMISSION_JUDGMENT.PARTIAL]: {
		tone: "partial",
		label: "Parcialmente correta",
	},
	[SUBMISSION_JUDGMENT.INCORRECT]: { tone: "incorrect", label: "Incorreta" },
} satisfies Record<
	(typeof SUBMISSION_JUDGMENT)[keyof typeof SUBMISSION_JUDGMENT],
	{ tone: RehearsalActivityStatusTone; label: string }
>;

/** The DOM id a navigator entry or a summary link jumps to. */
export function buildRehearsalActivityCardElementId(activityId: string) {
	return `atividade-${activityId}`;
}

/** Moves to one Activity at once (no smooth scroll) and focuses its title. */
export function jumpToRehearsalActivityCard(activityId: string) {
	const card = document.getElementById(
		buildRehearsalActivityCardElementId(activityId),
	);
	if (!card) return;
	card.scrollIntoView({ block: "start" });
	card
		.querySelector<HTMLElement>("[data-activity-title]")
		?.focus({ preventScroll: true });
}
