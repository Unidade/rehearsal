import { ACTIVITY_TYPE } from "@rehearsal/shared";
import { Check } from "lucide-react";
import { memo } from "react";
import type { RehearsalWorkspace } from "@/api/rehearsals";
import { Textarea } from "@/components/ui/textarea";
import {
	REHEARSAL_ACTIVITY_DRAFT_STATUS,
	type RehearsalActivityWorkspace,
	type RehearsalActivityWorkspaceEntry,
} from "@/lib/rehearsal-activity-workspace";
import { cn } from "@/lib/utils";
import { RehearsalActivityResponseFeedback } from "../rehearsal-feedback";
import {
	buildRehearsalActivityCardElementId,
	REHEARSAL_ACTIVITY_DRAFT_STATUS_PRESENTATION,
	REHEARSAL_ACTIVITY_STATUS_TONE_DOT,
} from "./activity-workspace-presentation";
import {
	useRehearsalActivityWorkspaceEntry,
	useRehearsalActivityWorkspaceSelection,
} from "./use-rehearsal-activity-workspace";

type RehearsalWorkspaceActivity = RehearsalWorkspace["activities"][number];

const EMPTY_REHEARSAL_ACTIVITY_ENTRY: RehearsalActivityWorkspaceEntry = {
	draftValue: "",
	status: REHEARSAL_ACTIVITY_DRAFT_STATUS.UNANSWERED,
	saveError: null,
	unsaved: false,
	saveAvailable: false,
	persisted: false,
	feedback: null,
};

/**
 * One Activity: its number, title, whether it is required, the prompt, the
 * answer, and how that answer stands with the API. It subscribes to its own
 * entry only, so typing here re-renders this card and nothing else.
 */
export const RehearsalActivityCard = memo(function RehearsalActivityCard({
	activity,
	position,
	activityWorkspace,
	readOnly,
}: {
	activity: RehearsalWorkspaceActivity;
	position: number;
	activityWorkspace: RehearsalActivityWorkspace;
	/** A finished Rehearsal shows answers and feedback, never edit chrome. */
	readOnly: boolean;
}) {
	const entry =
		useRehearsalActivityWorkspaceEntry(activityWorkspace, activity.id) ??
		EMPTY_REHEARSAL_ACTIVITY_ENTRY;
	const editingLocked = useRehearsalActivityWorkspaceSelection(
		activityWorkspace,
		(snapshot) => snapshot.editingLocked,
	);
	const flagged = useRehearsalActivityWorkspaceSelection(
		activityWorkspace,
		(snapshot) =>
			snapshot.missingActivityIds.includes(activity.id) ||
			(snapshot.finalizationAttemptBlocked &&
				snapshot.unsavedActivityIds.includes(activity.id)),
	);
	const titleId = `${buildRehearsalActivityCardElementId(activity.id)}-titulo`;

	return (
		<article
			id={buildRehearsalActivityCardElementId(activity.id)}
			aria-labelledby={titleId}
			className={cn(
				"scroll-mt-4 rounded-xl border bg-card p-4 sm:p-5 [content-visibility:auto] [contain-intrinsic-size:auto_16rem]",
				flagged ? "border-destructive" : "border-border",
			)}
		>
			<header className="flex items-start gap-3">
				<span
					aria-hidden="true"
					className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-secondary text-xs font-semibold tabular-nums text-secondary-foreground"
				>
					{position}
				</span>
				<div className="min-w-0 flex-1">
					<div className="flex flex-wrap items-center gap-x-2 gap-y-1">
						<h3
							id={titleId}
							data-activity-title
							tabIndex={-1}
							className="text-sm font-semibold leading-6 outline-none"
						>
							{activity.title}
						</h3>
						<span
							className={cn(
								"rounded-full px-2 py-0.5 text-[11px] font-medium",
								activity.required
									? "bg-primary/10 text-primary"
									: "bg-muted text-muted-foreground",
							)}
						>
							{activity.required ? "Obrigatória" : "Opcional"}
						</span>
					</div>
					<p className="mt-1.5 max-w-prose text-sm leading-relaxed text-foreground/85 whitespace-pre-wrap [overflow-wrap:anywhere]">
						{activity.configuration.prompt}
					</p>
				</div>
				{readOnly ? null : (
					<RehearsalActivitySaveStatus
						entry={entry}
						onRetry={() =>
							void activityWorkspace.saveActivityResponse(activity.id)
						}
					/>
				)}
			</header>

			<div className="mt-4 sm:pl-9">
				{activity.type === ACTIVITY_TYPE.FREE_TEXT ? (
					readOnly ? (
						<p
							className={cn(
								"rounded-lg bg-muted/40 p-3 text-sm leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]",
								entry.draftValue ? "" : "text-muted-foreground",
							)}
						>
							{entry.draftValue || "Sem resposta."}
						</p>
					) : (
						<Textarea
							aria-labelledby={titleId}
							data-activity-answer
							placeholder="Sua resposta…"
							className="min-h-28 max-h-96 text-sm leading-relaxed [field-sizing:content]"
							value={entry.draftValue}
							disabled={editingLocked}
							onChange={(event) =>
								activityWorkspace.updateActivityDraft(
									activity.id,
									event.target.value,
								)
							}
							onBlur={() =>
								activityWorkspace.flushActivityDraftAutosave(activity.id)
							}
						/>
					)
				) : (
					<fieldset className="grid gap-2" aria-labelledby={titleId}>
						{activity.configuration.options.map((option) => {
							const checked = entry.draftValue === option.id;
							return (
								<label
									key={option.id}
									className={cn(
										"flex min-h-11 items-center gap-3 rounded-lg border border-border px-3 py-2 text-sm transition-colors duration-150",
										"has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/40",
										"has-[:checked]:border-primary has-[:checked]:bg-primary/5",
										readOnly || editingLocked
											? "cursor-default"
											: "cursor-pointer hover:bg-muted/50",
										readOnly && !checked ? "opacity-60" : "",
									)}
								>
									<input
										type="radio"
										name={`atividade-${activity.id}`}
										value={option.id}
										checked={checked}
										disabled={readOnly || editingLocked}
										onChange={() =>
											activityWorkspace.updateActivityDraft(
												activity.id,
												option.id,
											)
										}
										className="peer sr-only"
									/>
									<span
										aria-hidden="true"
										className="flex size-4 shrink-0 items-center justify-center rounded-full border border-muted-foreground/60 peer-checked:border-primary peer-checked:bg-primary peer-checked:text-primary-foreground"
									>
										{checked ? (
											<Check className="size-3" strokeWidth={3} />
										) : null}
									</span>
									<span className="min-w-0 [overflow-wrap:anywhere]">
										{option.label}
									</span>
								</label>
							);
						})}
					</fieldset>
				)}
				{entry.feedback ? (
					<RehearsalActivityResponseFeedback feedback={entry.feedback} />
				) : null}
			</div>
		</article>
	);
});

function RehearsalActivitySaveStatus({
	entry,
	onRetry,
}: {
	entry: RehearsalActivityWorkspaceEntry;
	onRetry: () => void;
}) {
	if (entry.status === REHEARSAL_ACTIVITY_DRAFT_STATUS.UNANSWERED) return null;
	const { label, tone } =
		REHEARSAL_ACTIVITY_DRAFT_STATUS_PRESENTATION[entry.status];
	const failed = entry.status === REHEARSAL_ACTIVITY_DRAFT_STATUS.SAVE_FAILED;
	return (
		<div className="flex shrink-0 flex-col items-end gap-1">
			<span
				role="status"
				aria-live="polite"
				className="flex items-center gap-1.5 text-[11px] whitespace-nowrap text-muted-foreground"
			>
				<span
					aria-hidden="true"
					className={cn(
						"size-1.5 rounded-full",
						REHEARSAL_ACTIVITY_STATUS_TONE_DOT[tone],
					)}
				/>
				{label}
			</span>
			{failed ? (
				<button
					type="button"
					onClick={onRetry}
					title={entry.saveError ?? undefined}
					className="text-[11px] font-medium text-primary underline-offset-2 hover:underline"
				>
					Tentar de novo
				</button>
			) : null}
		</div>
	);
}
