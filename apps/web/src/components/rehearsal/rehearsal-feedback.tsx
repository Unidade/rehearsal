import {
	type ActivityResponseJudgment,
	FEEDBACK_SOURCE,
	SUBMISSION_JUDGMENT,
} from "@rehearsal/shared";
import type { ActivityResponse } from "@rehearsal/shared/contracts/activity-response";
import type { RehearsalReview } from "@rehearsal/shared/contracts/review";
import {
	CheckCircle2,
	CircleAlert,
	CircleDot,
	MessageSquareText,
} from "lucide-react";
import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

/** The dashboard links here; the card scrolls itself into view when it is the URL hash. */
export const REHEARSAL_INSTRUCTOR_REVIEW_ANCHOR_ID = "parecer-do-instrutor";

type RehearsalActivityResponseFeedbackValue = NonNullable<
	ActivityResponse["feedback"]
>;

const REHEARSAL_ACTIVITY_RESPONSE_JUDGMENT_PRESENTATION = {
	[SUBMISSION_JUDGMENT.CORRECT]: {
		label: "Correta",
		icon: CheckCircle2,
		className:
			"border-emerald-600/30 bg-emerald-600/10 text-emerald-800 dark:text-emerald-200",
	},
	[SUBMISSION_JUDGMENT.PARTIAL]: {
		label: "Parcialmente correta",
		icon: CircleDot,
		className:
			"border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-200",
	},
	[SUBMISSION_JUDGMENT.INCORRECT]: {
		label: "Incorreta",
		icon: CircleAlert,
		className: "border-destructive/30 bg-destructive/10 text-destructive",
	},
} satisfies Record<
	ActivityResponseJudgment,
	{ label: string; icon: typeof CheckCircle2; className: string }
>;

const REHEARSAL_ACTIVITY_RESPONSE_FEEDBACK_SOURCE_LABEL = {
	[FEEDBACK_SOURCE.AUTO]: "Correção automática",
	[FEEDBACK_SOURCE.INSTRUCTOR]: "Revisão do instrutor",
} satisfies Record<RehearsalActivityResponseFeedbackValue["source"], string>;

/** The verdict and message the Student may see under one saved answer. */
export function RehearsalActivityResponseFeedback({
	feedback,
}: {
	feedback: RehearsalActivityResponseFeedbackValue;
}) {
	const judgment =
		REHEARSAL_ACTIVITY_RESPONSE_JUDGMENT_PRESENTATION[feedback.judgment];
	const JudgmentIcon = judgment.icon;
	return (
		<div
			className="mt-3 space-y-1.5 rounded-md border border-border bg-muted/40 p-3"
			data-feedback-source={feedback.source}
		>
			<div className="flex flex-wrap items-center gap-2">
				<span
					className={cn(
						"inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium",
						judgment.className,
					)}
				>
					<JudgmentIcon className="size-3.5" aria-hidden="true" />
					{judgment.label}
				</span>
				<span className="text-[11px] uppercase tracking-wide text-muted-foreground">
					{REHEARSAL_ACTIVITY_RESPONSE_FEEDBACK_SOURCE_LABEL[feedback.source]}
				</span>
			</div>
			{feedback.message ? (
				<p className="whitespace-pre-wrap text-sm leading-relaxed">
					{feedback.message}
				</p>
			) : null}
		</div>
	);
}

/**
 * The Instructor's overall review of the Rehearsal. Strengths and improvements
 * are each optional, but a review always has at least one.
 */
export function RehearsalInstructorReviewCard({
	review,
}: {
	review: RehearsalReview;
}) {
	const cardRef = useRef<HTMLElement | null>(null);
	useEffect(() => {
		if (window.location.hash !== `#${REHEARSAL_INSTRUCTOR_REVIEW_ANCHOR_ID}`) {
			return;
		}
		cardRef.current?.scrollIntoView({ block: "start" });
		cardRef.current?.focus({ preventScroll: true });
	}, []);

	return (
		<section
			ref={cardRef}
			id={REHEARSAL_INSTRUCTOR_REVIEW_ANCHOR_ID}
			tabIndex={-1}
			aria-labelledby={`${REHEARSAL_INSTRUCTOR_REVIEW_ANCHOR_ID}-title`}
			className="max-h-[40vh] shrink-0 overflow-y-auto border-b border-border bg-card px-5 py-4 outline-none"
		>
			<div className="mx-auto max-w-5xl space-y-3">
				<div className="flex flex-wrap items-baseline justify-between gap-2">
					<h2
						id={`${REHEARSAL_INSTRUCTOR_REVIEW_ANCHOR_ID}-title`}
						className="flex items-center gap-2 text-sm font-semibold"
					>
						<MessageSquareText className="size-4" aria-hidden="true" />
						Parecer do instrutor
					</h2>
					<span className="text-xs text-muted-foreground">
						{new Intl.DateTimeFormat("pt-BR", {
							dateStyle: "short",
							timeStyle: "short",
						}).format(new Date(review.reviewedAt))}
					</span>
				</div>
				<div className="grid gap-4 sm:grid-cols-2">
					{review.strengths ? (
						<div>
							<h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
								Pontos fortes
							</h3>
							<p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed">
								{review.strengths}
							</p>
						</div>
					) : null}
					{review.improvements ? (
						<div>
							<h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
								O que melhorar
							</h3>
							<p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed">
								{review.improvements}
							</p>
						</div>
					) : null}
				</div>
			</div>
		</section>
	);
}
