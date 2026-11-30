import {
	ACTIVITY_TYPE,
	REHEARSAL_LIFECYCLE_STATE,
	type RehearsalLifecycleState,
} from "@rehearsal/shared";
import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { CheckCircle2, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import type { ActivityResponse } from "@rehearsal/shared/contracts/activity-response";
import { RehearsalActivityResponseFeedback } from "./rehearsal-feedback";
import {
	finalizeRehearsal,
	listRehearsalActivityResponses,
	type RehearsalWorkspace,
	saveRehearsalActivityResponse,
} from "@/api/rehearsals";
import {
	createRehearsalActivityWorkspace,
	REHEARSAL_ACTIVITY_DRAFT_STATUS,
	REHEARSAL_ACTIVITY_FINALIZATION_BLOCKER,
	REHEARSAL_ACTIVITY_FINALIZATION_PHASE,
	REHEARSAL_ACTIVITY_RESPONSES_LOAD_STATUS,
	type RehearsalActivityDraftStatus,
	type RehearsalActivityFinalizationBlocker,
	type RehearsalActivityWorkspaceInputs,
} from "@/lib/rehearsal-activity-workspace";

type WorkspaceActivity = RehearsalWorkspace["activities"][number];

const REHEARSAL_CONVERSATION_END_CONFIRMATION_MESSAGE =
	"Finalizar agora encerra a conversa com o stakeholder e bloqueia suas respostas permanentemente. Deseja continuar?";

/**
 * Activities live beside the conversation. Responses are editable drafts
 * through Conversing and Completing; only the explicit Finalize locks them as
 * Evidence, and saving one never completes the Rehearsal. The drafts, saves,
 * and finalization guard live in `createRehearsalActivityWorkspace`; this hook
 * binds one to the page for the Rehearsal.
 */
export function useRehearsalActivityWorkspaceController({
	rehearsalId,
	activities,
	activityResponseEditingAllowed,
	finalizationRequiresConversationEndConfirmation,
	snapshotActivityResponses,
	reloadRehearsalWorkspace,
}: RehearsalActivityWorkspaceInputs & {
	rehearsalId: string;
	/** The Responses in the latest workspace snapshot, which carry new feedback. */
	snapshotActivityResponses: readonly ActivityResponse[];
	reloadRehearsalWorkspace: () => void;
}) {
	const reloadRehearsalWorkspaceRef = useRef(reloadRehearsalWorkspace);
	useEffect(() => {
		reloadRehearsalWorkspaceRef.current = reloadRehearsalWorkspace;
	}, [reloadRehearsalWorkspace]);

	const inputs = useMemo(
		() => ({
			activities,
			activityResponseEditingAllowed,
			finalizationRequiresConversationEndConfirmation,
		}),
		[
			activities,
			activityResponseEditingAllowed,
			finalizationRequiresConversationEndConfirmation,
		],
	);
	const inputsRef = useRef(inputs);
	inputsRef.current = inputs;

	const activityWorkspace = useMemo(() => {
		const workspace = createRehearsalActivityWorkspace({
			listActivityResponses: (signal) =>
				listRehearsalActivityResponses(rehearsalId, signal),
			saveActivityResponse: (command) =>
				saveRehearsalActivityResponse(rehearsalId, command),
			finalizeRehearsal: (command) => finalizeRehearsal(rehearsalId, command),
			confirmConversationEnd: () =>
				window.confirm(REHEARSAL_CONVERSATION_END_CONFIRMATION_MESSAGE),
			reloadRehearsalWorkspace: () => reloadRehearsalWorkspaceRef.current(),
		});
		workspace.updateInputs(inputsRef.current);
		return workspace;
	}, [rehearsalId]);

	useEffect(() => {
		activityWorkspace.connect();
		return () => activityWorkspace.disconnect();
	}, [activityWorkspace]);
	useEffect(() => {
		activityWorkspace.updateInputs(inputs);
	}, [activityWorkspace, inputs]);
	useEffect(() => {
		activityWorkspace.mergeRehearsalSnapshotActivityResponses(
			snapshotActivityResponses,
		);
	}, [activityWorkspace, snapshotActivityResponses]);

	const snapshot = useSyncExternalStore(
		activityWorkspace.subscribe,
		activityWorkspace.getSnapshot,
	);
	return {
		snapshot,
		updateActivityDraft: activityWorkspace.updateActivityDraft,
		saveActivityResponse: activityWorkspace.saveActivityResponse,
		discardUnsavedActivityDrafts:
			activityWorkspace.discardUnsavedActivityDrafts,
		retryActivityResponsesLoad: activityWorkspace.retryActivityResponsesLoad,
		finalizeRehearsal: activityWorkspace.finalizeRehearsal,
	};
}

export type RehearsalActivityWorkspaceController = ReturnType<
	typeof useRehearsalActivityWorkspaceController
>;

/** The phase note beside the saved count; only Completing has one to say. */
const REHEARSAL_ACTIVITY_PHASE_NOTE = {
	[REHEARSAL_LIFECYCLE_STATE.READY]: null,
	[REHEARSAL_LIFECYCLE_STATE.CONVERSING]: null,
	[REHEARSAL_LIFECYCLE_STATE.COMPLETING]: " · conversa encerrada",
	[REHEARSAL_LIFECYCLE_STATE.COMPLETED]: null,
	[REHEARSAL_LIFECYCLE_STATE.EXPIRED]: null,
	[REHEARSAL_LIFECYCLE_STATE.ARCHIVED]: null,
} satisfies Record<RehearsalLifecycleState, string | null>;

const REHEARSAL_ACTIVITY_DRAFT_STATUS_LABEL = {
	[REHEARSAL_ACTIVITY_DRAFT_STATUS.UNANSWERED]: null,
	[REHEARSAL_ACTIVITY_DRAFT_STATUS.UNSAVED]: "Alterações não salvas",
	[REHEARSAL_ACTIVITY_DRAFT_STATUS.SAVING]: "Salvando…",
	[REHEARSAL_ACTIVITY_DRAFT_STATUS.SAVE_FAILED]: "Alterações não salvas",
	[REHEARSAL_ACTIVITY_DRAFT_STATUS.SAVED]: "Rascunho salvo",
} satisfies Record<RehearsalActivityDraftStatus, string | null>;

const REHEARSAL_ACTIVITY_FINALIZATION_BLOCKER_MESSAGE = {
	[REHEARSAL_ACTIVITY_FINALIZATION_BLOCKER.RESPONSES_NOT_LOADED]:
		"Suas respostas salvas ainda não foram carregadas.",
	[REHEARSAL_ACTIVITY_FINALIZATION_BLOCKER.SAVE_PENDING]:
		"Aguarde o salvamento das respostas antes de finalizar.",
	[REHEARSAL_ACTIVITY_FINALIZATION_BLOCKER.UNSAVED_CHANGES]:
		"Salve ou descarte as alterações não salvas antes de finalizar.",
} satisfies Record<RehearsalActivityFinalizationBlocker, string>;

export function ActivityWorkspacePanel({
	activities,
	lifecycleState,
	activityWorkspaceController,
	className,
}: {
	activities: WorkspaceActivity[];
	lifecycleState: RehearsalLifecycleState;
	activityWorkspaceController: RehearsalActivityWorkspaceController;
	className?: string;
}) {
	const {
		snapshot,
		updateActivityDraft,
		saveActivityResponse,
		discardUnsavedActivityDrafts,
		retryActivityResponsesLoad,
		finalizeRehearsal,
	} = activityWorkspaceController;
	const finalizing =
		snapshot.finalizationPhase !== REHEARSAL_ACTIVITY_FINALIZATION_PHASE.IDLE;
	const unsavedChangesBlockFinalization =
		snapshot.finalizationAttemptBlocked &&
		snapshot.finalizationBlockers.includes(
			REHEARSAL_ACTIVITY_FINALIZATION_BLOCKER.UNSAVED_CHANGES,
		);

	return (
		<section
			className={cn(
				"flex h-full flex-col overflow-hidden border-l border-border bg-card",
				className,
			)}
		>
			<header className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
				<div>
					<h2 className="text-sm font-medium">Atividades</h2>
					<p className="text-[11px] text-muted-foreground">
						{snapshot.persistedResponseCount}/{activities.length} salvas
						{REHEARSAL_ACTIVITY_PHASE_NOTE[lifecycleState]}
					</p>
				</div>
			</header>

			<div className="flex-1 space-y-5 overflow-y-auto p-4">
				{snapshot.responsesLoadStatus ===
				REHEARSAL_ACTIVITY_RESPONSES_LOAD_STATUS.LOADING ? (
					<p className="flex items-center gap-2 text-xs text-muted-foreground">
						<Loader2 className="size-3.5 animate-spin" />
						Carregando respostas salvas…
					</p>
				) : null}
				{snapshot.responsesLoadStatus ===
				REHEARSAL_ACTIVITY_RESPONSES_LOAD_STATUS.FAILED ? (
					<div
						role="alert"
						className="space-y-2 rounded-lg border border-destructive p-3 text-xs"
					>
						<p className="text-destructive">
							Não foi possível carregar suas respostas salvas.{" "}
							{snapshot.responsesLoadError}
						</p>
						<Button
							type="button"
							size="sm"
							variant="outline"
							onClick={retryActivityResponsesLoad}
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

				{activities.map((activity) => {
					const entry = snapshot.entries[activity.id];
					const draftValue = entry?.draftValue ?? "";
					const status =
						entry?.status ?? REHEARSAL_ACTIVITY_DRAFT_STATUS.UNANSWERED;
					const highlighted =
						snapshot.missingActivityIds.includes(activity.id) ||
						(unsavedChangesBlockFinalization && entry?.unsaved === true);
					return (
						<article
							key={activity.id}
							className={
								highlighted
									? "rounded-lg border border-destructive p-3"
									: "rounded-lg border border-border p-3"
							}
						>
							<h3 className="text-sm font-medium">{activity.title}</h3>
							<p className="mt-1 text-sm leading-relaxed text-muted-foreground">
								{activity.configuration.prompt}
							</p>

							{activity.type === ACTIVITY_TYPE.FREE_TEXT ? (
								<Textarea
									rows={4}
									placeholder="Sua resposta…"
									className="mt-3 text-sm"
									value={draftValue}
									disabled={snapshot.editingLocked}
									onChange={(event) =>
										updateActivityDraft(activity.id, event.target.value)
									}
								/>
							) : (
								<div className="mt-3 space-y-2">
									{activity.configuration.options.map((option) => (
										<label
											key={option.id}
											className="flex items-center gap-2 rounded-md border border-border px-3 py-2 text-sm"
										>
											<input
												type="radio"
												name={`activity-${activity.id}`}
												value={option.id}
												checked={draftValue === option.id}
												disabled={snapshot.editingLocked}
												onChange={() =>
													updateActivityDraft(activity.id, option.id)
												}
											/>
											{option.label}
										</label>
									))}
								</div>
							)}

							<div className="mt-3 flex flex-wrap items-center gap-3">
								<Button
									type="button"
									size="sm"
									variant="outline"
									disabled={entry?.saveAvailable !== true}
									onClick={() => void saveActivityResponse(activity.id)}
								>
									{status === REHEARSAL_ACTIVITY_DRAFT_STATUS.SAVING ? (
										<Loader2 className="size-3.5 animate-spin" />
									) : null}
									Salvar rascunho
								</Button>
								{REHEARSAL_ACTIVITY_DRAFT_STATUS_LABEL[status] ? (
									<span
										aria-live="polite"
										className="flex items-center gap-1 text-[11px] text-muted-foreground"
									>
										{status === REHEARSAL_ACTIVITY_DRAFT_STATUS.SAVED ? (
											<CheckCircle2 className="size-3.5" />
										) : null}
										{REHEARSAL_ACTIVITY_DRAFT_STATUS_LABEL[status]}
									</span>
								) : null}
								{entry?.saveError ? (
									<span role="alert" className="text-[11px] text-destructive">
										{entry.saveError}
									</span>
								) : null}
							</div>
							{entry?.feedback ? (
								<RehearsalActivityResponseFeedback feedback={entry.feedback} />
							) : null}
						</article>
					);
				})}
			</div>

			<footer className="space-y-2 border-t border-border p-4">
				{snapshot.finalizationAttemptBlocked
					? snapshot.finalizationBlockers.map((blocker) => (
							<p
								key={blocker}
								role="alert"
								className="text-xs text-destructive"
							>
								{REHEARSAL_ACTIVITY_FINALIZATION_BLOCKER_MESSAGE[blocker]}
							</p>
						))
					: null}
				{unsavedChangesBlockFinalization ? (
					<Button
						type="button"
						size="sm"
						variant="outline"
						className="w-full"
						onClick={() =>
							discardUnsavedActivityDrafts(snapshot.unsavedActivityIds)
						}
					>
						Descartar alterações não salvas
					</Button>
				) : null}
				{snapshot.finalizationError ? (
					<p role="alert" className="text-xs text-destructive">
						{snapshot.finalizationError}
					</p>
				) : null}
				<Button
					type="button"
					className="w-full"
					disabled={
						snapshot.editingLocked ||
						snapshot.finalizationBlockers.includes(
							REHEARSAL_ACTIVITY_FINALIZATION_BLOCKER.SAVE_PENDING,
						) ||
						snapshot.finalizationBlockers.includes(
							REHEARSAL_ACTIVITY_FINALIZATION_BLOCKER.RESPONSES_NOT_LOADED,
						)
					}
					onClick={() => void finalizeRehearsal()}
				>
					{finalizing ? <Loader2 className="size-4 animate-spin" /> : null}
					Finalizar prática
				</Button>
				<p className="text-[11px] leading-4 text-muted-foreground">
					Finalizar bloqueia suas respostas salvas como evidência. Salvar um
					rascunho nunca finaliza a prática.
				</p>
			</footer>
		</section>
	);
}
