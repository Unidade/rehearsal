import { Mic, MicOff } from "lucide-react";
import { memo } from "react";
import { LiveWaveform } from "@/components/ui/live-waveform";
import type { RehearsalBootPhase } from "@/hooks/useRehearsalBoot";
import { useAudioStore } from "@/stores/audio-store";

/**
 * One label and one dot per boot phase — no phase left to guesswork.
 *
 * The dot carries the phase's *kind*, not just a colour: `busy` phases are
 * still working and spin, `ready` phases are waiting on the Student, `live`
 * is the steady green, and `error` is terminal. Every busy phase used to share
 * one flat grey with no motion, which made "the app is loading" and "the app
 * has given up" look identical in the one spot the Student watches.
 */
const CONNECTION_STATUS = {
	bootstrapping: { label: "Preparando", kind: "busy" },
	"loading-assets": { label: "Carregando cenário", kind: "busy" },
	"starting-session": { label: "Iniciando sessão", kind: "busy" },
	"session-error": { label: "Sessão indisponível", kind: "error" },
	"awaiting-gesture": { label: "Aguardando você", kind: "ready" },
	connecting: { label: "Conectando", kind: "busy" },
	live: { label: "Ao vivo", kind: "live" },
	interrupted: { label: "Reconectando", kind: "busy" },
	"conversation-closed": { label: "Conversa encerrada", kind: "idle" },
	"asset-error": { label: "Cenário indisponível", kind: "error" },
	"audio-error": { label: "Áudio indisponível", kind: "error" },
	"read-only": { label: "Somente leitura", kind: "idle" },
} satisfies Record<RehearsalBootPhase, { label: string; kind: StatusKind }>;

type StatusKind = "busy" | "ready" | "live" | "error" | "idle";

/**
 * The dot itself. Busy phases render a ring that spins around the dot, so the
 * indicator reads as work in progress at a glance and from across a room —
 * colour alone would carry none of that, and none for a colour-blind Student.
 */
const STATUS_DOT = {
	busy: { tone: "bg-primary/70", spins: true },
	ready: { tone: "bg-primary", spins: false },
	live: { tone: "bg-emerald-500", spins: false },
	error: { tone: "bg-destructive", spins: false },
	idle: { tone: "bg-muted-foreground/40", spins: false },
} satisfies Record<StatusKind, { tone: string; spins: boolean }>;

/**
 * Voice controls anchored to the stage: the input waveform, mute, and one
 * explicit connection status driven by the boot machine — replacing the hint
 * pills that each guessed at the state from a different flag.
 */
export const VoiceDock = memo(function VoiceDock({
	phase,
	hint,
	compact = false,
}: {
	phase: RehearsalBootPhase;
	/** The pre-Live wait, in the boot machine's words; empty once Live. */
	hint?: string;
	/**
	 * Inside the live card: status and mute only. The waveform unmounts, which
	 * also closes its own read-only capture and animation loop; the published
	 * LiveKit track is untouched.
	 */
	compact?: boolean;
}) {
	const isMuted = useAudioStore((s) => s.isMuted);
	const isUserSpeaking = useAudioStore((s) => s.isUserSpeaking);
	const toggleMute = useAudioStore((s) => s.toggleMute);
	const isMicReady = useAudioStore((s) => s.isMicReady);
	const preferredMicDeviceId = useAudioStore((s) => s.preferredMicDeviceId);

	const isReadOnly = phase === "read-only";
	const isLive = phase === "live";
	const isAwaitingGesture = phase === "awaiting-gesture";
	// LiveKit owns the published capture track, so the waveform opens its own
	// read-only capture on the same device. It follows
	// the microphone rather than the boot phase, which is the fastest way to
	// tell a granted-but-silent microphone from a working one.
	const isMicPipelineActive = isMicReady && !isMuted;
	const { label, kind } = CONNECTION_STATUS[phase];
	const { tone, spins } = STATUS_DOT[kind];

	if (isReadOnly) return null;

	// One tree for both sizes: the waveform keeps its place, so shrinking to
	// the live card resizes it instead of reopening its capture and context.
	return (
		<div className="pointer-events-auto flex flex-col items-center gap-2">
			{compact ? null : (
				<div
					role="status"
					aria-live="polite"
					className="flex items-center gap-1.5 rounded-full border border-border/40 bg-background/70 px-2.5 py-1 backdrop-blur-sm"
				>
					<span
						className="relative flex size-3 items-center justify-center"
						aria-hidden="true"
					>
						{spins ? (
							<span className="absolute inset-0 animate-spin rounded-full border border-primary/25 border-t-primary" />
						) : null}
						<span className={`size-1.5 rounded-full ${tone}`} />
					</span>
					<span className="text-[10px] text-muted-foreground">{label}</span>
				</div>
			)}

			{hint && !compact ? (
				<p
					role="status"
					aria-live="polite"
					className="max-w-xs rounded-full bg-background/70 px-3 py-1 text-center text-[11px] leading-4 text-muted-foreground backdrop-blur-sm"
				>
					{hint}
				</p>
			) : null}

			<div
				className={
					compact
						? "relative flex items-center gap-1.5 rounded-full border border-border/50 bg-background/80 p-1 pl-2 shadow-md backdrop-blur-xl"
						: "relative flex items-center gap-3 rounded-[28px] border border-border/50 bg-background/75 px-2 py-2 shadow-lg backdrop-blur-2xl"
				}
			>
				{compact ? (
					<span
						role="status"
						aria-live="polite"
						aria-label={label}
						title={label}
						className="relative flex size-3 shrink-0 items-center justify-center"
					>
						{spins ? (
							<span className="absolute inset-0 animate-spin rounded-full border border-primary/25 border-t-primary" />
						) : null}
						<span className={`size-1.5 rounded-full ${tone}`} />
					</span>
				) : null}
				<div
					className={
						compact ? "relative hidden w-12 sm:block" : "relative w-32 sm:w-40"
					}
				>
					<LiveWaveform
						active={isMicPipelineActive}
						vadActive={isMicPipelineActive && isUserSpeaking}
						processing={false}
						deviceId={preferredMicDeviceId ?? undefined}
						height={compact ? 24 : 44}
						barWidth={2}
						barGap={2}
						barRadius={1}
						sensitivity={2}
						mode="static"
						fadeEdges={true}
						fadeWidth={compact ? 6 : 16}
						className="text-primary/80"
					/>
				</div>

				{compact ? null : <div className="h-8 w-px bg-border/60" />}

				{/*
				 * During `awaiting-gesture` the button stays enabled and does nothing
				 * on purpose: the click itself is the gesture the browser demands,
				 * picked up by the window listener in `useRealtimeAudio`. A disabled
				 * button fires no click, which would leave the Student pressing the
				 * one control that looks like the way in.
				 */}
				<button
					type="button"
					onClick={(event) => {
						event.stopPropagation();
						if (isLive) toggleMute();
					}}
					disabled={!isLive && !isAwaitingGesture}
					aria-label={
						isAwaitingGesture
							? "Ativar áudio e microfone"
							: isMuted
								? "Ativar microfone"
								: "Desativar microfone"
					}
					aria-pressed={!isMuted}
					className="relative z-10 rounded-full outline-none focus-visible:ring-3 focus-visible:ring-primary/50 disabled:opacity-50"
				>
					<div
						className={`flex items-center justify-center rounded-full transition-colors duration-200 ${
							compact ? "size-8" : "size-14"
						} ${
							isMuted
								? "bg-destructive text-white"
								: "bg-primary text-primary-foreground"
						}`}
					>
						{isMuted ? (
							<MicOff className={compact ? "size-4" : "size-6"} />
						) : (
							<Mic className={compact ? "size-4" : "size-6"} />
						)}
					</div>
				</button>
			</div>
		</div>
	);
});
