import { Loader2 } from "lucide-react";
import { memo } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
	REHEARSAL_ACTIVITY_FINALIZATION_BLOCKER,
	REHEARSAL_ACTIVITY_FINALIZATION_PHASE,
	REHEARSAL_ACTIVITY_RESPONSES_LOAD_STATUS,
	type RehearsalActivityWorkspace,
} from "@/lib/rehearsal-activity-workspace";
import {
	jumpToRehearsalActivityCard,
	REHEARSAL_ACTIVITY_FINALIZATION_BLOCKER_MESSAGE,
} from "./activity-workspace-presentation";
import { useRehearsalActivityWorkspaceSelection } from "./use-rehearsal-activity-workspace";

/**
 * Pinned under the Activities: what Finalize would lock, the one action that
 * locks it, and why it cannot yet. Ending the conversation is confirmed in an
 * in-app dialog driven by the workspace's own phase.
 */
export const RehearsalActivityFinalizeBar = memo(
	function RehearsalActivityFinalizeBar({
		activityCount,
		activityWorkspace,
		finalizationRequiresConversationEndConfirmation,
	}: {
		activityCount: number;
		activityWorkspace: RehearsalActivityWorkspace;
		finalizationRequiresConversationEndConfirmation: boolean;
	}) {
		const select = useRehearsalActivityWorkspaceSelection;
		const savedCount = select(
			activityWorkspace,
			(snapshot) => snapshot.persistedResponseCount,
		);
		const unansweredRequiredActivityIds = select(
			activityWorkspace,
			(snapshot) => snapshot.unansweredRequiredActivityIds,
		);
		const phase = select(
			activityWorkspace,
			(snapshot) => snapshot.finalizationPhase,
		);
		const attemptBlocked = select(
			activityWorkspace,
			(snapshot) => snapshot.finalizationAttemptBlocked,
		);
		const blockers = select(
			activityWorkspace,
			(snapshot) => snapshot.finalizationBlockers,
		);
		const unsavedActivityIds = select(
			activityWorkspace,
			(snapshot) => snapshot.unsavedActivityIds,
		);
		const finalizationError = select(
			activityWorkspace,
			(snapshot) => snapshot.finalizationError,
		);
		const responsesLoaded = select(
			activityWorkspace,
			(snapshot) =>
				snapshot.responsesLoadStatus ===
				REHEARSAL_ACTIVITY_RESPONSES_LOAD_STATUS.LOADED,
		);
		const editingAllowed = select(
			activityWorkspace,
			(snapshot) => !snapshot.editingLocked,
		);

		const working =
			phase === REHEARSAL_ACTIVITY_FINALIZATION_PHASE.SETTLING_SAVES ||
			phase === REHEARSAL_ACTIVITY_FINALIZATION_PHASE.FINALIZING;
		const confirmationOpen =
			phase ===
				REHEARSAL_ACTIVITY_FINALIZATION_PHASE.AWAITING_CONVERSATION_END_CONFIRMATION ||
			(finalizationRequiresConversationEndConfirmation &&
				phase === REHEARSAL_ACTIVITY_FINALIZATION_PHASE.FINALIZING);
		const unsavedBlocksFinalization =
			attemptBlocked &&
			blockers.includes(
				REHEARSAL_ACTIVITY_FINALIZATION_BLOCKER.UNSAVED_CHANGES,
			);
		const firstMissingRequired = unansweredRequiredActivityIds[0];

		return (
			<footer className="shrink-0 border-t border-border bg-card/95 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-sm">
				<div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-4 gap-y-2">
					<div className="min-w-0 flex-1 text-xs leading-5">
						<p className="font-medium tabular-nums">
							{savedCount} de {activityCount} salvas
							{firstMissingRequired ? (
								<>
									{" · "}
									<button
										type="button"
										onClick={() =>
											jumpToRehearsalActivityCard(firstMissingRequired)
										}
										className="font-medium text-destructive underline-offset-2 hover:underline"
									>
										{unansweredRequiredActivityIds.length === 1
											? "1 obrigatória sem resposta"
											: `${unansweredRequiredActivityIds.length} obrigatórias sem resposta`}
									</button>
								</>
							) : null}
						</p>
						{attemptBlocked
							? blockers
									.filter(
										(blocker) =>
											blocker !==
											REHEARSAL_ACTIVITY_FINALIZATION_BLOCKER.SAVE_PENDING,
									)
									.map((blocker) => (
										<p key={blocker} role="alert" className="text-destructive">
											{REHEARSAL_ACTIVITY_FINALIZATION_BLOCKER_MESSAGE[blocker]}
										</p>
									))
							: null}
						{finalizationError ? (
							<p role="alert" className="text-destructive">
								{finalizationError}
							</p>
						) : (
							<p className="hidden text-muted-foreground sm:block">
								Suas respostas são salvas automaticamente. Finalizar as bloqueia
								como evidência.
							</p>
						)}
					</div>
					<div className="flex shrink-0 items-center gap-2">
						{unsavedBlocksFinalization ? (
							<Button
								type="button"
								size="sm"
								variant="outline"
								onClick={() =>
									activityWorkspace.discardUnsavedActivityDrafts(
										unsavedActivityIds,
									)
								}
							>
								Descartar alterações
							</Button>
						) : null}
						<Button
							type="button"
							size="sm"
							disabled={!editingAllowed || !responsesLoaded || working}
							onClick={() => void activityWorkspace.finalizeRehearsal()}
						>
							{working ? <Loader2 className="size-4 animate-spin" /> : null}
							Finalizar prática
						</Button>
					</div>
				</div>
				<ConfirmDialog
					open={confirmationOpen}
					onOpenChange={(open) => {
						if (!open) activityWorkspace.cancelRehearsalFinalization();
					}}
					title="Encerrar a conversa e finalizar?"
					description="Finalizar agora encerra a conversa com o stakeholder e bloqueia suas respostas permanentemente."
					confirmLabel="Encerrar e finalizar"
					cancelLabel="Continuar conversando"
					pending={phase === REHEARSAL_ACTIVITY_FINALIZATION_PHASE.FINALIZING}
					pendingLabel="Finalizando..."
					onConfirm={() =>
						void activityWorkspace.confirmRehearsalConversationEnd()
					}
				>
					<p className="text-sm text-muted-foreground tabular-nums">
						{savedCount} de {activityCount} respostas salvas serão enviadas como
						evidência.
					</p>
				</ConfirmDialog>
			</footer>
		);
	},
);
