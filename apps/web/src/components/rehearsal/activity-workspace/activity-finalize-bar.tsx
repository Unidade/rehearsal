import { Loader2 } from "lucide-react";
import { memo } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
	REHEARSAL_ACTIVITY_FINALIZATION_PHASE,
	type RehearsalActivityWorkspace,
} from "@/lib/rehearsal-activity-workspace";
import { cn } from "@/lib/utils";
import { jumpToRehearsalActivityCard } from "./activity-workspace-presentation";
import { useRehearsalActivityWorkspaceSelection } from "./use-rehearsal-activity-workspace";

/**
 * Pinned under the Activities: how many answers Finalize would send, that
 * they are sent only then, the one action that sends them, and why it cannot
 * yet. Finalize is always confirmed in an in-app dialog driven by the
 * workspace's own phase, before or after the conversation time runs out.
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
		const answeredCount = select(
			activityWorkspace,
			(snapshot) => snapshot.answeredActivityCount,
		);
		const unansweredRequiredActivityIds = select(
			activityWorkspace,
			(snapshot) => snapshot.unansweredRequiredActivityIds,
		);
		const missingActivityIds = select(
			activityWorkspace,
			(snapshot) => snapshot.missingActivityIds,
		);
		const phase = select(
			activityWorkspace,
			(snapshot) => snapshot.finalizationPhase,
		);
		const finalizationError = select(
			activityWorkspace,
			(snapshot) => snapshot.finalizationError,
		);
		const editingAllowed = select(
			activityWorkspace,
			(snapshot) => !snapshot.editingLocked,
		);
		const draftStorageAvailable = select(
			activityWorkspace,
			(snapshot) => snapshot.draftStorageAvailable,
		);

		const finalizing =
			phase === REHEARSAL_ACTIVITY_FINALIZATION_PHASE.FINALIZING;
		const confirmationOpen =
			phase === REHEARSAL_ACTIVITY_FINALIZATION_PHASE.AWAITING_CONFIRMATION ||
			finalizing;
		const firstMissingRequired = unansweredRequiredActivityIds[0];

		return (
			<footer className="shrink-0 border-t border-border bg-card/95 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-sm">
				<div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-4 gap-y-2">
					<div className="min-w-0 flex-1 text-xs leading-5">
						<p className="font-medium tabular-nums">
							{activityCount > 0
								? `Respondidas: ${answeredCount} de ${activityCount}`
								: "Sem atividades obrigatórias"}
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
						{missingActivityIds.length > 0 ? (
							<p role="alert" className="text-destructive">
								Responda às atividades marcadas para finalizar.
							</p>
						) : null}
						{finalizationError ? (
							<p role="alert" className="text-destructive">
								{finalizationError} Suas respostas foram mantidas.
							</p>
						) : null}
						{activityCount > 0 && (
							<p
								data-activity-draft-storage={
									draftStorageAvailable ? "available" : "unavailable"
								}
								className={cn(
									draftStorageAvailable
										? "text-muted-foreground"
										: "text-amber-700 dark:text-amber-400",
								)}
							>
								{draftStorageAvailable
									? "As respostas ficam nesta aba até você confirmar o envio."
									: "Não foi possível guardar neste dispositivo. Não recarregue a página antes de finalizar."}
							</p>
						)}
					</div>
					<div className="flex shrink-0 items-center gap-2">
						<Button
							type="button"
							size="sm"
							disabled={!editingAllowed}
							onClick={activityWorkspace.finalizeRehearsal}
						>
							{finalizing ? <Loader2 className="size-4 animate-spin" /> : null}
							Finalizar prática
						</Button>
					</div>
				</div>
				<ConfirmDialog
					open={confirmationOpen}
					onOpenChange={(open) => {
						if (!open) activityWorkspace.cancelRehearsalFinalization();
					}}
					title={
						finalizationRequiresConversationEndConfirmation
							? "Encerrar a conversa e finalizar?"
							: "Finalizar prática?"
					}
					description={
						activityCount
							? "Depois do envio, você não poderá alterar suas respostas."
							: "Você poderá consultar a entrevista depois de finalizar."
					}
					confirmLabel={activityCount ? "Enviar e finalizar" : "Finalizar"}
					cancelLabel={
						finalizationRequiresConversationEndConfirmation
							? "Continuar conversando"
							: "Voltar"
					}
					pending={finalizing}
					pendingLabel="Enviando..."
					onConfirm={() =>
						void activityWorkspace.confirmRehearsalFinalization()
					}
				>
					{activityCount > 0 && (
						<p className="text-sm text-muted-foreground tabular-nums">
							Respostas a enviar: {answeredCount} de {activityCount}.
						</p>
					)}
				</ConfirmDialog>
			</footer>
		);
	},
);
