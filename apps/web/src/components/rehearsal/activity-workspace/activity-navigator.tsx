import { memo } from "react";
import type { RehearsalWorkspace } from "@/api/rehearsals";
import {
	REHEARSAL_ACTIVITY_DRAFT_STATUS,
	type RehearsalActivityWorkspace,
	type RehearsalActivityWorkspaceSnapshot,
} from "@/lib/rehearsal-activity-workspace";
import { cn } from "@/lib/utils";
import {
	buildRehearsalActivityCardElementId,
	jumpToRehearsalActivityCard,
	REHEARSAL_ACTIVITY_DRAFT_STATUS_PRESENTATION,
	REHEARSAL_ACTIVITY_JUDGMENT_TONE,
	REHEARSAL_ACTIVITY_STATUS_TONE_DOT,
	type RehearsalActivityStatusTone,
} from "./activity-workspace-presentation";
import { useRehearsalActivityWorkspaceSelection } from "./use-rehearsal-activity-workspace";

type RehearsalWorkspaceActivity = RehearsalWorkspace["activities"][number];

/**
 * One mark per Activity, encoded as a single string so the navigator
 * re-renders only when some mark changes, never on a keystroke.
 */
function selectRehearsalActivityNavigatorMarks(
	activities: readonly RehearsalWorkspaceActivity[],
	readOnly: boolean,
) {
	return (snapshot: RehearsalActivityWorkspaceSnapshot) =>
		activities
			.map((activity) => {
				const entry = snapshot.entries[activity.id];
				if (readOnly && entry?.feedback) {
					return `${REHEARSAL_ACTIVITY_JUDGMENT_TONE[entry.feedback.judgment].tone}:${REHEARSAL_ACTIVITY_JUDGMENT_TONE[entry.feedback.judgment].label}`;
				}
				const status =
					entry?.status ?? REHEARSAL_ACTIVITY_DRAFT_STATUS.UNANSWERED;
				if (
					snapshot.missingActivityIds.includes(activity.id) ||
					(!readOnly &&
						activity.required &&
						status === REHEARSAL_ACTIVITY_DRAFT_STATUS.UNANSWERED &&
						snapshot.finalizationError !== null)
				) {
					return "missing:Obrigatória sem resposta";
				}
				const { tone, label } =
					REHEARSAL_ACTIVITY_DRAFT_STATUS_PRESENTATION[status];
				return `${tone}:${label}`;
			})
			.join("|");
}

/**
 * Every Activity at a glance, numbered as in the list: a rail beside the
 * cards on a wide pane, a scrolling strip above them on a narrow one. A click
 * jumps straight to the card.
 */
export const RehearsalActivityNavigator = memo(
	function RehearsalActivityNavigator({
		activities,
		activityWorkspace,
		readOnly,
	}: {
		activities: readonly RehearsalWorkspaceActivity[];
		activityWorkspace: RehearsalActivityWorkspace;
		readOnly: boolean;
	}) {
		const marks = useRehearsalActivityWorkspaceSelection(
			activityWorkspace,
			selectRehearsalActivityNavigatorMarks(activities, readOnly),
		).split("|");

		return (
			<nav
				aria-label="Lista de atividades"
				className="min-w-0 border-b border-border @3xl:border-b-0 @3xl:border-r"
			>
				<ol className="flex gap-1 overflow-x-auto p-2 [scrollbar-width:thin] @3xl:flex-col @3xl:overflow-x-visible @3xl:overflow-y-auto @3xl:p-3">
					{activities.map((activity, index) => {
						const [tone, label] = (marks[index] ?? "idle:").split(":") as [
							RehearsalActivityStatusTone,
							string,
						];
						return (
							<li key={activity.id} className="shrink-0">
								<a
									href={`#${buildRehearsalActivityCardElementId(activity.id)}`}
									onClick={(event) => {
										event.preventDefault();
										jumpToRehearsalActivityCard(activity.id);
									}}
									className="flex min-h-10 items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm outline-none hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/40 @3xl:min-h-11"
								>
									<span className="relative flex size-6 shrink-0 items-center justify-center rounded-full bg-secondary text-xs font-semibold tabular-nums text-secondary-foreground">
										{index + 1}
										<span
											aria-hidden="true"
											className={cn(
												"absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full ring-2 ring-background",
												REHEARSAL_ACTIVITY_STATUS_TONE_DOT[tone],
											)}
										/>
									</span>
									<span className="hidden min-w-0 flex-1 @3xl:block">
										<span className="block truncate font-medium leading-5">
											{activity.title}
										</span>
										<span className="block truncate text-[11px] leading-4 text-muted-foreground">
											{activity.required ? "Obrigatória" : "Opcional"}
											{label ? ` · ${label}` : ""}
										</span>
									</span>
									<span className="sr-only @3xl:hidden">
										{activity.title}, {label}
									</span>
								</a>
							</li>
						);
					})}
				</ol>
			</nav>
		);
	},
);
