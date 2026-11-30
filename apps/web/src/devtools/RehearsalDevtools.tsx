import { useEffect, useRef, useState } from "react";
import { getSharedAudioContext } from "@/lib/browser-audio";
import {
	connectFrequencySourceToLipsync,
	disconnectLipsyncInput,
	frequencySourceFromAnalyser,
} from "@/lib/lipsync";
import { useAudioStore } from "@/stores/audio-store";
import { useAvatarStore } from "@/stores/avatar-store";
import { useChatStore } from "@/stores/chat-store";
import { useDevTelemetry } from "./useDevTelemetry";
import { useRehearsalDevtoolsControls } from "./rehearsal-controls";
import { useStreamMonitor } from "./useStreamMonitor";

/**
 * The Rehearsal development panel: microphone and Speech Engine connection
 * state on one screen, plus microphone monitoring and lightweight renderer
 * statistics sampled inside the Canvas.
 *
 * Everything here is read-only observation of state that already exists — the
 * Zustand stores plus the `devtools/telemetry` channels — so the panel can be
 * deleted without touching a single feature file. It is only ever mounted by
 * `devtools/index.tsx`, behind `import.meta.env.DEV`.
 *
 * TanStack Devtools owns visibility. The panel only observes existing stores
 * and invokes commands registered by the active Rehearsal route.
 */
export function RehearsalDevtools() {
	const controls = useRehearsalDevtoolsControls();
	const [isMonitoring, setIsMonitoring] = useState(false);

	if (!controls) {
		return (
			<div className="p-4 font-mono text-xs text-muted-foreground">
				Abra uma Rehearsal para acompanhar a cena, o áudio e a conexão.
			</div>
		);
	}

	return (
		<div className="h-full overflow-y-auto p-3 font-mono text-[11px]">
			<div className="space-y-3">
				<MicrophoneSection
					isMonitoring={isMonitoring}
					onToggleMonitoring={() => setIsMonitoring((on) => !on)}
				/>
				<RealtimeSection onEngineOfflineChange={controls.setEngineOffline} />
				<SceneSection />
			</div>
		</div>
	);
}

// ── Sections ────────────────────────────────────────────────────────────

function MicrophoneSection({
	isMonitoring,
	onToggleMonitoring,
}: {
	isMonitoring: boolean;
	onToggleMonitoring: () => void;
}) {
	const stream = useAudioStore((s) => s.userMediaStream);
	const isMicReady = useAudioStore((s) => s.isMicReady);
	const isMuted = useAudioStore((s) => s.isMuted);
	const isUserSpeaking = useAudioStore((s) => s.isUserSpeaking);
	const { level, peak } = useStreamMonitor(stream, { playback: isMonitoring });
	const track = stream?.getAudioTracks()[0] ?? null;

	// The device is chosen in the pre-rehearsal check, not here: one owner for
	// that decision, and no way to switch a capture that is already live.
	return (
		<Section title="Microfone">
			{/*
			 * There is only a stream to inspect in debug/mock mode. A live
			 * Rehearsal has none — LiveKit owns the published capture track — so the
			 * rows below fall back to `micReady`, the room's speaker detection, and
			 * the connection state.
			 */}
			<Row label="stream (mock)">
				<Pill tone={stream ? "good" : "idle"}>
					{stream ? "ativo" : "nenhum"}
				</Pill>
			</Row>
			<Row label="micReady">
				<Pill tone={isMicReady ? "good" : "warn"}>{String(isMicReady)}</Pill>
			</Row>
			<Row label="mudo">
				<Pill tone={isMuted ? "warn" : "idle"}>{String(isMuted)}</Pill>
			</Row>
			<Row label="falando">
				<Pill tone={isUserSpeaking ? "good" : "idle"}>
					{isUserSpeaking ? "sim" : "não"}
				</Pill>
			</Row>
			{track ? (
				<>
					<Row label="device">
						<span className="max-w-[9rem] truncate" title={track.label}>
							{track.label || "sem rótulo"}
						</span>
					</Row>
					<Row label="track">
						<span>
							{track.readyState} · {track.enabled ? "enabled" : "disabled"}
							{track.muted ? " · muted" : ""}
						</span>
					</Row>
				</>
			) : null}
			<Row label="nível">
				<span>
					{level.toFixed(3)} / pico {peak.toFixed(3)}
				</span>
			</Row>
			<Meter value={Math.min(1, level * 4)} />
			<button
				type="button"
				onClick={onToggleMonitoring}
				disabled={!stream}
				className={`w-full rounded border px-2 py-1 text-[10px] disabled:opacity-40 ${
					isMonitoring
						? "border-amber-500/50 bg-amber-500/10 text-amber-600 dark:text-amber-300"
						: "border-border/60 hover:bg-secondary"
				}`}
			>
				{isMonitoring ? "parar retorno do microfone" : "ouvir meu microfone"}
			</button>
			{isMonitoring ? (
				<p className="text-[10px] text-muted-foreground">
					Use fones: o retorno pelos alto-falantes realimenta o microfone.
				</p>
			) : null}
		</Section>
	);
}

function RealtimeSection({
	onEngineOfflineChange,
}: {
	onEngineOfflineChange: (offline: boolean) => void;
}) {
	const liveAgentConnection = useAudioStore((s) => s.liveAgentConnection);
	const isLeiaSpeaking = useAudioStore((s) => s.isLeiaSpeaking);
	const isLeiaGenerating = useAudioStore((s) => s.isLeiaGenerating);
	const isEngineOffline = useAudioStore((s) => s.isEngineOffline);
	const messageCount = useChatStore((s) => s.messages.length);

	return (
		<Section title="Sessão de voz (LiveKit)">
			<button
				type="button"
				onClick={() => onEngineOfflineChange(!isEngineOffline)}
				className={`w-full rounded border px-2 py-1 text-[10px] ${
					isEngineOffline
						? "border-amber-500/50 bg-amber-500/10 text-amber-600 dark:text-amber-300"
						: "border-border/60 hover:bg-secondary"
				}`}
			>
				{isEngineOffline
					? "reconectar a sessão de voz"
					: "desconectar e ficar offline"}
			</button>
			<Row label="conexão">
				{liveAgentConnection.status === "reconnecting" ? (
					<Pill tone="warn">interrompida</Pill>
				) : liveAgentConnection.status === "connected" ? (
					<Pill tone="good">conectada</Pill>
				) : liveAgentConnection.status === "connecting" ? (
					<Pill tone="warn">conectando</Pill>
				) : (
					<Pill tone="bad">offline</Pill>
				)}
			</Row>
			<Row label="sessão pronta">
				<Pill
					tone={liveAgentConnection.status === "connected" ? "good" : "idle"}
				>
					{String(liveAgentConnection.status === "connected")}
				</Pill>
			</Row>
			<Row label="entrada">
				<Pill tone={isLeiaGenerating ? "good" : "idle"}>
					{isLeiaGenerating ? "gerando" : "ocioso"}
				</Pill>
			</Row>
			<Row label="saída (voz)">
				<Pill tone={isLeiaSpeaking ? "good" : "idle"}>
					{isLeiaSpeaking ? "falando" : "silêncio"}
				</Pill>
			</Row>
			{/*
			 * No received-level meter here: `saída (voz)` above comes from the
			 * Agent's own `lk.agent.state` attribute, which is the same signal that
			 * drives the avatar's mouth.
			 */}
			<Row label="mensagens">
				<span>{messageCount}</span>
			</Row>
			{liveAgentConnection.status === "failed" ? (
				<p className="break-words text-destructive">
					{liveAgentConnection.failure.code}
				</p>
			) : null}
		</Section>
	);
}

function SceneSection() {
	const isAvatarReady = useAvatarStore((s) => s.isAvatarReady);
	const assetError = useAvatarStore((s) => s.assetError);
	const scene = useDevTelemetry("scene");
	const audioRef = useRef<HTMLAudioElement | null>(null);
	const sampleAnalyserRef = useRef<AnalyserNode | null>(null);
	const [sampleState, setSampleState] = useState<
		"idle" | "loading" | "playing" | "error"
	>("idle");

	useEffect(() => {
		return () => {
			audioRef.current?.pause();
			disconnectLipsyncInput();
			if (useAudioStore.getState().isLeiaSpeaking) {
				useAudioStore.getState().setLeiaSpeaking(false);
			}
		};
	}, []);

	const playLipsyncSample = async () => {
		if (sampleState === "loading") return;
		const current = audioRef.current;
		if (current && !current.paused) {
			current.pause();
			current.currentTime = 0;
			useAudioStore.getState().setLeiaSpeaking(false);
			setSampleState("idle");
			return;
		}

		setSampleState("loading");
		const audio = current ?? new Audio("/audios/OpenAI_Alloy_test.mp3");
		audioRef.current = audio;
		audio.volume = useAudioStore.getState().outputVolume;
		audio.onplaying = () => {
			useAudioStore.getState().setLeiaSpeaking(true);
			setSampleState("playing");
		};
		audio.onended = () => {
			useAudioStore.getState().setLeiaSpeaking(false);
			disconnectLipsyncInput();
			setSampleState("idle");
		};
		audio.onerror = () => {
			useAudioStore.getState().setLeiaSpeaking(false);
			setSampleState("error");
		};

		// Lipsync reads a frequency source, not an element. In a Rehearsal that
		// source is an analyser over the Agent's audio track; here it is one this
		// panel owns, resampled over the same 100–8000 Hz voice range so the
		// visemes match what a real turn would produce.
		if (!sampleAnalyserRef.current) {
			const context = getSharedAudioContext();
			const analyser = context.createAnalyser();
			analyser.fftSize = 2048;
			const source = context.createMediaElementSource(audio);
			source.connect(analyser);
			analyser.connect(context.destination);
			sampleAnalyserRef.current = analyser;
		}
		connectFrequencySourceToLipsync(
			frequencySourceFromAnalyser(sampleAnalyserRef.current),
		);

		try {
			await audio.play();
		} catch {
			useAudioStore.getState().setLeiaSpeaking(false);
			setSampleState("error");
		}
	};

	return (
		<Section title="Cena 3D">
			<Row label="renderer">
				<span className="max-w-[10rem] truncate" title={scene?.renderer}>
					{scene?.renderer ?? "—"}
				</span>
			</Row>
			<Row label="render">
				<span>
					{scene
						? `${scene.fps} fps · ${scene.calls} calls · ${scene.triangles} tri`
						: "—"}
				</span>
			</Row>
			<Row label="memória">
				<span>
					{scene ? `${scene.geometries} geo · ${scene.textures} tex` : "—"}
				</span>
			</Row>
			<Row label="avatar pronto">
				<Pill tone={isAvatarReady ? "good" : "warn"}>
					{String(isAvatarReady)}
				</Pill>
			</Row>
			<button
				type="button"
				onClick={() => void playLipsyncSample()}
				disabled={!isAvatarReady || sampleState === "loading"}
				className="w-full rounded border border-border/60 px-2 py-1 text-[10px] hover:bg-secondary disabled:opacity-40"
			>
				{sampleState === "playing"
					? "parar amostra de lipsync"
					: sampleState === "loading"
						? "carregando amostra…"
						: "reproduzir áudio de lipsync"}
			</button>
			{sampleState === "error" ? (
				<p className="text-[10px] text-destructive">
					Não foi possível reproduzir a amostra de áudio.
				</p>
			) : null}
			{assetError ? (
				<p className="break-words text-destructive">{assetError}</p>
			) : null}
		</Section>
	);
}

// ── Presentational helpers ──────────────────────────────────────────────

function Section({
	title,
	children,
}: {
	title: string;
	children: React.ReactNode;
}) {
	return (
		<section className="space-y-1">
			<h2 className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
				{title}
			</h2>
			<div className="space-y-1 rounded-md border border-border/50 px-2 py-1.5">
				{children}
			</div>
		</section>
	);
}

function Row({
	label,
	children,
}: {
	label: string;
	children: React.ReactNode;
}) {
	return (
		<div className="flex items-center justify-between gap-2">
			<span className="text-muted-foreground">{label}</span>
			<span className="text-right">{children}</span>
		</div>
	);
}

const TONES = {
	good: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
	warn: "bg-amber-500/15 text-amber-600 dark:text-amber-400",
	bad: "bg-destructive/15 text-destructive",
	idle: "bg-muted text-muted-foreground",
} as const;

function Pill({
	tone,
	children,
}: {
	tone: keyof typeof TONES;
	children: React.ReactNode;
}) {
	return (
		<span className={`rounded px-1.5 py-0.5 text-[10px] ${TONES[tone]}`}>
			{children}
		</span>
	);
}

function Meter({ value }: { value: number }) {
	return (
		<div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
			<div
				className="h-full rounded-full bg-primary transition-[width] duration-75"
				style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }}
			/>
		</div>
	);
}
