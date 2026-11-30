import { memo } from "react";
import { AvatarScene } from "@/components/avatar/AvatarScene";
import { Button } from "@/components/ui/button";
import type { RehearsalBootState } from "@/hooks/useRehearsalBoot";
import { rehearsalAvatarLipsyncDriver } from "@/lib/lipsync";
import { useAudioStore } from "@/stores/audio-store";
import { useAvatarStore } from "@/stores/avatar-store";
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

export const RehearsalStage = memo(function RehearsalStage({
	boot,
	onRetry,
}: {
	boot: RehearsalBootState;
	onRetry: () => void;
}) {
	return (
		<div className="relative flex h-full min-h-0 flex-col overflow-hidden bg-secondary/30">
			<div className="relative flex flex-1 items-center justify-center overflow-hidden">
				<RehearsalPracticeAvatarScene />
			</div>

			<RehearsalBootOverlay boot={boot} onRetry={onRetry} />

			<div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex flex-col items-center gap-2 pb-6">
				{boot.phase === "awaiting-gesture" ? (
					<StageGesture boot={boot} />
				) : boot.phase === "audio-error" ? (
					<div className="pointer-events-auto flex flex-col items-center gap-2">
						<p
							role="alert"
							className="max-w-sm rounded-full bg-background/70 px-3 py-1 text-center text-[11px] leading-4 text-muted-foreground backdrop-blur-sm"
						>
							{boot.error ?? boot.description}
						</p>
						<Button
							size="sm"
							className="rounded-full px-5"
							onClick={() => window.location.reload()}
						>
							Tentar novamente
						</Button>
					</div>
				) : boot.isVoiceEnabled ? (
					<VoiceDock
						phase={boot.phase}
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
