import type { RemoteAudioTrack } from "livekit-client";

/** One browser clock per attachment. No PCM, text, device labels or provider payloads. */
export class LiveAgentDiagnostics {
	#observer?: PerformanceObserver;
	#tasks = 0;
	#taskMs = 0;
	#frames = 0;
	#slowFrames = 0;
	#lastFrame = 0;
	#lastInputEnd?: number;
	#lastSpeech = 0;
	#closed = false;
	#acknowledgements = new Map<string, number>();
	#turnId?: string;
	readonly #start: number;
	readonly #liveSessionId: string;
	constructor(liveSessionId: string, start: number) {
		this.#start = start;
		this.#liveSessionId = liveSessionId;
		try {
			if (
				globalThis.PerformanceObserver?.supportedEntryTypes.includes("longtask")
			) {
				this.#observer = new PerformanceObserver((list) => {
					for (const task of list.getEntries()) {
						this.#tasks++;
						this.#taskMs += task.duration;
					}
				});
				this.#observer.observe({ type: "longtask" });
			}
		} catch {
			/* Optional in embedded browsers. */
		}
	}
	record(
		stage: string,
		fields: Record<string, number | string | undefined> = {},
	) {
		if (this.#closed) return;
		try {
			console.info(
				JSON.stringify({
					event: "live_agent",
					liveSessionId: this.#liveSessionId,
					turnId: this.#turnId,
					stage,
					elapsedMs: Math.round(performance.now() - this.#start),
					...fields,
				}),
			);
		} catch {
			/* A diagnostic sink cannot block a turn. */
		}
	}
	speechCreated(value: string) {
		if (!/^[a-zA-Z0-9_-]{1,80}$/.test(value)) return;
		this.#turnId = value;
		this.record("speech_created");
	}
	inputStopped() {
		this.#lastInputEnd = performance.now();
	}
	sent(id: string) {
		if (this.#acknowledgements.size >= 64)
			this.#acknowledgements.delete(
				this.#acknowledgements.keys().next().value ?? "",
			);
		this.#acknowledgements.set(id, performance.now());
	}
	acknowledged(id: string) {
		const started = this.#acknowledgements.get(id);
		if (started === undefined) return;
		this.#acknowledgements.delete(id);
		this.record("typed_ack", {
			ackMs: performance.now() - started,
			clientMessageId: id,
		});
	}
	/** Piggyback on avatar frames and the existing pre-gain analyser. */
	playbackFrame(rms: number, track: RemoteAudioTrack) {
		const now = performance.now();
		if (
			this.#lastFrame &&
			now - this.#lastFrame > 25 &&
			document.visibilityState === "visible"
		)
			this.#slowFrames++;
		this.#lastFrame = now;
		this.#frames++;
		if (rms < 0.008) return;
		const gap = now - this.#lastSpeech;
		const first = !this.#lastSpeech;
		this.#lastSpeech = now;
		if (!first && gap < 600) return;
		this.record(first ? "first_playback_frame" : "playback_resumed", {
			sinceSpeakerInactiveMs:
				this.#lastInputEnd === undefined ? undefined : now - this.#lastInputEnd,
		});
		this.#lastInputEnd = undefined;
		void this.#sampleReceiver(track).catch(() => {});
	}
	async #sampleReceiver(track: RemoteAudioTrack) {
		const stats = await track.getRTCStatsReport();
		stats?.forEach((row) => {
			if (row.type !== "inbound-rtp") return;
			this.record("receiver", {
				jitterMs: row.jitter * 1000,
				packetsLost: row.packetsLost,
				concealedSamples: row.concealedSamples,
				meanJitterBufferMs: row.jitterBufferEmittedCount
					? (1000 * row.jitterBufferDelay) / row.jitterBufferEmittedCount
					: undefined,
			});
		});
	}
	close() {
		this.#observer?.disconnect();
		this.record("closed", {
			longTasks: this.#tasks,
			longTaskMs: this.#taskMs,
			avatarFrames: this.#frames,
			slowFrames: this.#slowFrames,
			pendingAcks: this.#acknowledgements.size,
		});
		this.#closed = true;
		this.#acknowledgements.clear();
	}
}
