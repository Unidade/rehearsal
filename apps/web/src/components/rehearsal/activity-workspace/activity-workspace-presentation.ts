import { SUBMISSION_JUDGMENT } from "@rehearsal/shared";
import {
	REHEARSAL_ACTIVITY_DRAFT_STATUS,
	REHEARSAL_ACTIVITY_FINALIZATION_BLOCKER,
	type RehearsalActivityDraftStatus,
	type RehearsalActivityFinalizationBlocker,
} from "@/lib/rehearsal-activity-workspace";

/** How each draft status reads beside its answer and in the navigator. */
export const REHEARSAL_ACTIVITY_DRAFT_STATUS_PRESENTATION = {
	[REHEARSAL_ACTIVITY_DRAFT_STATUS.UNANSWERED]: {
		label: "Sem resposta",
		tone: "idle",
	},
	[REHEARSAL_ACTIVITY_DRAFT_STATUS.UNSAVED]: {
		label: "Não salva",
		tone: "attention",
	},
	[REHEARSAL_ACTIVITY_DRAFT_STATUS.SAVE_SCHEDULED]: {
		label: "Salvando…",
		tone: "busy",
	},
	[REHEARSAL_ACTIVITY_DRAFT_STATUS.SAVING]: {
		label: "Salvando…",
		tone: "busy",
	},
	[REHEARSAL_ACTIVITY_DRAFT_STATUS.SAVE_FAILED]: {
		label: "Não salva",
		tone: "attention",
	},
	[REHEARSAL_ACTIVITY_DRAFT_STATUS.SAVED]: { label: "Salva", tone: "done" },
} satisfies Record<
	RehearsalActivityDraftStatus,
	{ label: string; tone: RehearsalActivityStatusTone }
>;

export type RehearsalActivityStatusTone =
	| "idle"
	| "busy"
	| "done"
	| "attention"
	| "missing"
	| "correct"
	| "partial"
	| "incorrect";

/** The dot each tone draws in the navigator and beside the answer. */
export const REHEARSAL_ACTIVITY_STATUS_TONE_DOT = {
	idle: "border border-muted-foreground/50 bg-transparent",
	busy: "bg-primary/60 animate-pulse motion-reduce:animate-none",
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

export const REHEARSAL_ACTIVITY_FINALIZATION_BLOCKER_MESSAGE = {
	[REHEARSAL_ACTIVITY_FINALIZATION_BLOCKER.RESPONSES_NOT_LOADED]:
		"Suas respostas salvas ainda não foram carregadas.",
	[REHEARSAL_ACTIVITY_FINALIZATION_BLOCKER.SAVE_PENDING]:
		"Aguarde o salvamento das respostas.",
	[REHEARSAL_ACTIVITY_FINALIZATION_BLOCKER.UNSAVED_CHANGES]:
		"Algumas respostas não foram salvas. Tente salvar de novo ou descarte a alteração.",
} satisfies Record<RehearsalActivityFinalizationBlocker, string>;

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
