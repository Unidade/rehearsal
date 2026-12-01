import {
	type ActivityResponseJudgment,
	FEEDBACK_SOURCE,
	SUBMISSION_JUDGMENT,
} from "@rehearsal/shared";
import type { ActivityResponse } from "@rehearsal/shared/contracts/activity-response";
import type { RehearsalReview } from "@rehearsal/shared/contracts/review";
import {
	CheckCircle2,
	ChevronDown,
	CircleAlert,
	CircleDot,
	MessageSquareText,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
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
						"inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap",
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
				<p className="whitespace-pre-wrap text-sm leading-relaxed [overflow-wrap:anywhere]">
					{feedback.message}
				</p>
			) : null}
		</div>
	);
}

/**
 * The Instructor's overall review of the Rehearsal. Strengths and improvements
 * are each optional, but a review always has at least one. The API sends it
 * only for a read-only Rehearsal. It opens expanded and can be collapsed to
 * give the transcript the full height.
 */
export function RehearsalInstructorReviewCard({
	review,
	className,
}: {
	review: RehearsalReview;
	className?: string;
}) {
	const cardRef = useRef<HTMLElement | null>(null);
	const [expanded, setExpanded] = useState(true);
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
			// May arrive live while the Student rereads a finished Rehearsal: a short fade-and-settle
			// bridges the stage moving down. Reduced motion keeps only the fade.
			className={cn(
				"scroll-mt-4 rounded-xl border border-border bg-card px-5 py-3 outline-none transition-[opacity,translate] duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] starting:-translate-y-1 starting:opacity-0 motion-reduce:starting:translate-y-0",
				className,
			)}
		>
			<details
				open={expanded}
				onToggle={(event) => setExpanded(event.currentTarget.open)}
				className="group"
			>
				<summary className="flex cursor-pointer list-none flex-wrap items-baseline justify-between gap-2 py-1 [&::-webkit-details-marker]:hidden">
					<h2
						id={`${REHEARSAL_INSTRUCTOR_REVIEW_ANCHOR_ID}-title`}
						className="flex items-center gap-2 text-sm font-semibold"
					>
						<MessageSquareText className="size-4" aria-hidden="true" />
						Parecer do instrutor
						<ChevronDown
							className="size-4 text-muted-foreground transition-transform duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] group-open:rotate-180 motion-reduce:transition-none"
							aria-hidden="true"
						/>
					</h2>
					<span className="text-xs text-muted-foreground">
						{formatRehearsalInstructorReviewInstant(review.reviewedAt)}
					</span>
				</summary>
				<div className="mt-2 grid gap-4 pb-1 sm:grid-cols-2">
					{review.strengths ? (
						<RehearsalInstructorReviewSection
							title="Pontos fortes"
							text={review.strengths}
						/>
					) : null}
					{review.improvements ? (
						<RehearsalInstructorReviewSection
							title="O que melhorar"
							text={review.improvements}
						/>
					) : null}
				</div>
			</details>
		</section>
	);
}

function RehearsalInstructorReviewSection({
	title,
	text,
}: {
	title: string;
	text: string;
}) {
	return (
		<div className="min-w-0">
			<h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
				{title}
			</h3>
			<p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed [overflow-wrap:anywhere]">
				{text}
			</p>
		</div>
	);
}

function formatRehearsalInstructorReviewInstant(value: string) {
	return new Intl.DateTimeFormat("pt-BR", {
		dateStyle: "short",
		timeStyle: "short",
	}).format(new Date(value));
}
