import { SUBMISSION_JUDGMENT } from "@rehearsal/shared";
import type { RehearsalReview } from "@rehearsal/shared/contracts/review";
import { Loader2 } from "lucide-react";
import { memo } from "react";
import type { RehearsalWorkspace } from "@/api/rehearsals";
import { Button } from "@/components/ui/button";
import {
	REHEARSAL_ACTIVITY_RESPONSES_LOAD_STATUS,
	type RehearsalActivityWorkspace,
} from "@/lib/rehearsal-activity-workspace";
import { RehearsalInstructorReviewCard } from "../rehearsal-feedback";
import { RehearsalActivityCard } from "./activity-card";
import { RehearsalActivityFinalizeBar } from "./activity-finalize-bar";
import { RehearsalActivityNavigator } from "./activity-navigator";
import { useRehearsalActivityWorkspaceSelection } from "./use-rehearsal-activity-workspace";

type RehearsalWorkspaceActivity = RehearsalWorkspace["activities"][number];

/** The heading a view switch focuses, so keyboard and screen readers land here. */
export const REHEARSAL_ACTIVITIES_PANE_HEADING_ID =
	"rehearsal-atividades-titulo";
export const REHEARSAL_ACTIVITIES_PANE_ID = "rehearsal-atividades";

/**
 * The Activities view: a navigator, one card per Activity, and the Finalize
 * bar. A read-only Rehearsal opens on its feedback instead, with no edit
 * chrome. Every count and status comes from the Activity workspace.
 */
export const RehearsalActivitiesPane = memo(function RehearsalActivitiesPane({
	activities,
	activityWorkspace,
	readOnly,
	review,
	finalizationRequiresConversationEndConfirmation,
}: {
	activities: readonly RehearsalWorkspaceActivity[];
	activityWorkspace: RehearsalActivityWorkspace;
	readOnly: boolean;
	review: RehearsalReview | null;
	finalizationRequiresConversationEndConfirmation: boolean;
}) {
	const loadStatus = useRehearsalActivityWorkspaceSelection(
		activityWorkspace,
		(snapshot) => snapshot.responsesLoadStatus,
	);
	const loadError = useRehearsalActivityWorkspaceSelection(
		activityWorkspace,
		(snapshot) => snapshot.responsesLoadError,
	);

	return (
		<section
			id={REHEARSAL_ACTIVITIES_PANE_ID}
			aria-labelledby={REHEARSAL_ACTIVITIES_PANE_HEADING_ID}
			className="@container flex h-full min-h-0 flex-col bg-background"
		>
			<div className="grid min-h-0 flex-1 grid-rows-[auto_minmax(0,1fr)] @3xl:grid-cols-[15rem_minmax(0,1fr)] @3xl:grid-rows-1">
				<RehearsalActivityNavigator
					activities={activities}
					activityWorkspace={activityWorkspace}
					readOnly={readOnly}
				/>
				<div className="min-h-0 overflow-y-auto overscroll-contain">
					<div className="mx-auto max-w-3xl space-y-4 px-4 pt-5 pb-48 sm:px-6 lg:pb-8">
						<header>
							<h2
								id={REHEARSAL_ACTIVITIES_PANE_HEADING_ID}
								tabIndex={-1}
								className="text-base font-semibold outline-none"
							>
								Atividades
							</h2>
							<p className="mt-0.5 text-xs text-muted-foreground">
								{readOnly
									? "Suas respostas finais e o feedback desta Rehearsal."
									: "Responda com base na conversa. A transcrição continua ao lado."}
							</p>
						</header>

						{review ? <RehearsalInstructorReviewCard review={review} /> : null}
						{readOnly ? (
							<RehearsalActivitiesFeedbackSummary
								activities={activities}
								activityWorkspace={activityWorkspace}
							/>
						) : null}

						{loadStatus === REHEARSAL_ACTIVITY_RESPONSES_LOAD_STATUS.LOADING ? (
							<p className="flex items-center gap-2 text-xs text-muted-foreground">
								<Loader2 className="size-3.5 animate-spin" />
								Carregando respostas salvas…
							</p>
						) : null}
						{loadStatus === REHEARSAL_ACTIVITY_RESPONSES_LOAD_STATUS.FAILED ? (
							<div
								role="alert"
								className="space-y-2 rounded-lg border border-destructive p-3 text-xs"
							>
								<p className="text-destructive">
									Não foi possível carregar suas respostas salvas. {loadError}
								</p>
								<Button
									type="button"
									size="sm"
									variant="outline"
									onClick={activityWorkspace.retryActivityResponsesLoad}
								>
									Tentar novamente
								</Button>
							</div>
						) : null}
						{activities.length === 0 ? (
							<p className="text-sm text-muted-foreground">
								Nenhuma atividade configurada para esta sala.
							</p>
						) : null}

						{activities.map((activity, index) => (
							<RehearsalActivityCard
								key={activity.id}
								activity={activity}
								position={index + 1}
								activityWorkspace={activityWorkspace}
								readOnly={readOnly}
							/>
						))}
					</div>
				</div>
			</div>
			{readOnly || activities.length === 0 ? null : (
				<RehearsalActivityFinalizeBar
					activityCount={activities.length}
					activityWorkspace={activityWorkspace}
					finalizationRequiresConversationEndConfirmation={
						finalizationRequiresConversationEndConfirmation
					}
				/>
			)}
		</section>
	);
});

/** Counts by verdict, so a finished Rehearsal reads as a result first. */
function RehearsalActivitiesFeedbackSummary({
	activities,
	activityWorkspace,
}: {
	activities: readonly RehearsalWorkspaceActivity[];
	activityWorkspace: RehearsalActivityWorkspace;
}) {
	const judgments = useRehearsalActivityWorkspaceSelection(
		activityWorkspace,
		(snapshot) =>
			activities
				.map((activity) => snapshot.entries[activity.id]?.feedback?.judgment)
				.join("|"),
	).split("|");
	const count = (judgment: string) =>
		judgments.filter((value) => value === judgment).length;
	const pending = judgments.filter((value) => value === "").length;
	const items = [
		{
			singular: "correta",
			plural: "corretas",
			value: count(SUBMISSION_JUDGMENT.CORRECT),
		},
		{
			singular: "parcialmente correta",
			plural: "parcialmente corretas",
			value: count(SUBMISSION_JUDGMENT.PARTIAL),
		},
		{
			singular: "incorreta",
			plural: "incorretas",
			value: count(SUBMISSION_JUDGMENT.INCORRECT),
		},
		{
			singular: "sem feedback ainda",
			plural: "sem feedback ainda",
			value: pending,
		},
	].filter((item) => item.value > 0);
	if (items.length === 0) return null;
	return (
		<ul
			className="flex flex-wrap gap-2 text-xs"
			aria-label="Resumo do feedback"
		>
			{items.map((item) => (
				<li
					key={item.plural}
					className="rounded-full border border-border bg-card px-3 py-1 tabular-nums"
				>
					<span className="font-semibold">{item.value}</span>{" "}
					{item.value === 1 ? item.singular : item.plural}
				</li>
			))}
		</ul>
	);
}
