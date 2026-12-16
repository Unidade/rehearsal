import { memo } from "react";
import { AvatarScene } from "@/components/avatar/AvatarScene";
import { Button } from "@/components/ui/button";
import type { RehearsalBootState } from "@/hooks/useRehearsalBoot";
import { rehearsalAvatarLipsyncDriver } from "@/lib/lipsync";
import { useAudioStore } from "@/stores/audio-store";
import { useAvatarStore } from "@/stores/avatar-store";
import { cn } from "@/lib/utils";
import { RehearsalBootOverlay } from "./boot-overlay";
import { VoiceDock } from "./voice-dock";

/**
 * The Student's practice scene: the only scene bound to the Rehearsal's
 * avatar store, whose readiness and failures gate the boot machine, and the
 * only one driven by the Rehearsal's lipsync and greeting.
 */
function RehearsalPracticeAvatarScene() {
	const modelPath = useAvatarStore((s) => s.modelPath);
	const backgroundImage = useAvatarStore((s) => s.backgroundImage);
	const assetError = useAvatarStore((s) => s.assetError);
	const greetingUnlocked = useAvatarStore((s) => s.isGreetingUnlocked);
	const setAvatarReady = useAvatarStore((s) => s.setAvatarReady);
	const setAssetError = useAvatarStore((s) => s.setAssetError);
	return (
		<AvatarScene
			modelPath={modelPath}
			backgroundImage={backgroundImage}
			lipsync={rehearsalAvatarLipsyncDriver}
			greetingUnlocked={greetingUnlocked}
			assetError={assetError}
			onReadinessChange={setAvatarReady}
			onAssetError={setAssetError}
		/>
	);
}

/** How the stage shows: the large scene, or the live card beside the Activities. */
export const REHEARSAL_STAGE_PRESENTATION = {
	STAGE: "stage",
	CARD: "card",
} as const;
export type RehearsalStagePresentation =
	(typeof REHEARSAL_STAGE_PRESENTATION)[keyof typeof REHEARSAL_STAGE_PRESENTATION];

/**
 * The stage. Its avatar scene keeps the same place in the tree in both
 * presentations, so switching to the live card only resizes the canvas: no
 * remount, no new WebGL context, no reconnect. Only the chrome around the
 * scene changes.
 */
export const RehearsalStage = memo(function RehearsalStage({
	boot,
	onRetry,
	presentation = REHEARSAL_STAGE_PRESENTATION.STAGE,
	stakeholderName,
	onOpenConversation,
}: {
	boot: RehearsalBootState;
	onRetry: () => void;
	presentation?: RehearsalStagePresentation;
	stakeholderName?: string | null;
	/** The live card returns to the conversation when clicked. */
	onOpenConversation?: () => void;
}) {
	const isCard = presentation === REHEARSAL_STAGE_PRESENTATION.CARD;
	return (
		<div className="relative flex h-full min-h-0 flex-col overflow-hidden bg-secondary/30">
			<div className="relative flex flex-1 items-center justify-center overflow-hidden">
				<RehearsalPracticeAvatarScene />
			</div>

			<RehearsalBootOverlay boot={boot} onRetry={onRetry} compact={isCard} />

			{isCard ? (
				<RehearsalStageLiveCardChrome
					stakeholderName={stakeholderName ?? null}
					onOpenConversation={onOpenConversation}
				/>
			) : null}

			{/*
			 * The dock keeps this slot in both presentations, so the waveform's
			 * capture and audio context survive a switch.
			 */}
			<div
				className={cn(
					"pointer-events-none absolute inset-x-0 bottom-0 z-20 flex flex-col items-center gap-2",
					isCard ? "p-2" : "pb-6",
				)}
			>
				{boot.phase === "awaiting-gesture" ? (
					isCard ? (
						<Button
							size="sm"
							className="pointer-events-auto rounded-full"
							onClick={(event) => {
								event.stopPropagation();
								useAudioStore.getState().setHasUserInteracted();
							}}
						>
							Entrar
						</Button>
					) : (
						<StageGesture boot={boot} />
					)
				) : boot.phase === "audio-error" ? (
					<RehearsalStageLiveAgentRecovery
						boot={boot}
						onRetry={onRetry}
						compact={isCard}
					/>
				) : boot.isVoiceEnabled ? (
					<VoiceDock
						phase={boot.phase}
						compact={isCard}
						hint={
							boot.isOverlayVisible ? undefined : (boot.error ?? boot.title)
						}
					/>
				) : null}
			</div>
		</div>
	);
});

/**
 * The explicit retry for a failed live conversation, in both presentations:
 * it replaces the dead attempt in place, so no presentation leaves the Student
 * reloading the page to get the Stakeholder back. The click still reaches the
 * window, where it doubles as the gesture that resumes playback.
 */
function RehearsalStageLiveAgentRecovery({
	boot,
	onRetry,
	compact,
}: {
	boot: RehearsalBootState;
	onRetry: () => void;
	compact: boolean;
}) {
	return (
		<div
			className={cn(
				"pointer-events-auto flex flex-col items-center",
				compact ? "gap-1" : "gap-2",
			)}
		>
			<p
				role="alert"
				className={cn(
					"rounded-2xl bg-background/80 px-3 py-1 text-center text-muted-foreground backdrop-blur-sm",
					compact
						? "max-w-56 text-[10px] leading-3.5"
						: "max-w-sm text-[11px] leading-4",
				)}
			>
				{boot.error ?? boot.description}
			</p>
			<Button
				size="sm"
				className={cn("rounded-full", compact ? "h-7 px-3 text-xs" : "px-5")}
				onClick={onRetry}
			>
				Tentar novamente
			</Button>
		</div>
	);
}

/**
 * The live card's chrome: who is speaking and a way back to the
 * conversation. Speaking state is read here, so a turn change re-renders this
 * chrome and never the workspace.
 */
function RehearsalStageLiveCardChrome({
	stakeholderName,
	onOpenConversation,
}: {
	stakeholderName: string | null;
	onOpenConversation?: () => void;
}) {
	const isStakeholderSpeaking = useAudioStore((s) => s.isLeiaSpeaking);
	return (
		<>
			<button
				type="button"
				onClick={onOpenConversation}
				aria-label="Voltar para a conversa"
				className={cn(
					"absolute inset-0 z-10 rounded-[inherit] outline-none ring-inset transition-shadow duration-150 focus-visible:ring-3 focus-visible:ring-primary/60",
					isStakeholderSpeaking ? "ring-2 ring-emerald-500/80" : "",
				)}
			/>
			<div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-center gap-1.5 p-2">
				<span className="flex min-w-0 items-center gap-1.5 rounded-full bg-background/80 px-2 py-0.5 text-[11px] font-medium shadow-sm backdrop-blur-sm">
					<span
						aria-hidden="true"
						className={cn(
							"size-1.5 shrink-0 rounded-full",
							isStakeholderSpeaking
								? "bg-emerald-500"
								: "bg-muted-foreground/50",
						)}
					/>
					<span className="truncate">{stakeholderName ?? "Stakeholder"}</span>
					<span className="sr-only">
						{isStakeholderSpeaking ? " está falando" : ""}
					</span>
				</span>
			</div>
		</>
	);
}

/**
 * The one gesture browsers require before they will play the Simulated
 * Stakeholder's audio. The microphone was already chosen and granted on the
 * preparation screen, so nothing here touches `getUserMedia` — in a voice Room
 * or a text-only one alike.
 */
function StageGesture({ boot }: { boot: RehearsalBootState }) {
	return (
		<div className="pointer-events-auto w-[min(26rem,calc(100vw-2rem))] rounded-2xl border border-border/50 bg-background/90 p-4 text-center shadow-xl backdrop-blur-xl">
			<h2 className="font-medium text-sm text-foreground">{boot.title}</h2>
			<p className="mt-1 text-xs leading-5 text-muted-foreground">
				{boot.description}
				{boot.isVoiceEnabled
					? ""
					: " Esta sala é apenas por texto: escreva suas falas na transcrição."}
			</p>
			<Button
				className="mt-4 w-full rounded-full"
				onClick={() => useAudioStore.getState().setHasUserInteracted()}
			>
				Entrar na Rehearsal
			</Button>
		</div>
	);
}
