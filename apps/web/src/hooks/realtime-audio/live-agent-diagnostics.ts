import type { RemoteAudioTrack } from "livekit-client";

import { z } from "zod";

const inboundAudio = z.object({
	type: z.literal("inbound-rtp"),
	kind: z.literal("audio").optional(),
	playoutId: z.string().optional(),
	jitter: z.number().optional(),
	packetsLost: z.number().optional(),
	concealedSamples: z.number().optional(),
	jitterBufferDelay: z.number().optional(),
	jitterBufferEmittedCount: z.number().optional(),
	totalDecodeTime: z.number().optional(),
	framesDecoded: z.number().optional(),
});
const audioPlayout = z.object({
	type: z.literal("media-playout"),
	totalPlayoutDelay: z.number(),
	totalSamplesCount: z.number(),
});

type Receiver = Pick<RemoteAudioTrack, "getRTCStatsReport">;

function meanMilliseconds(
	seconds: number | undefined,
	count: number | undefined,
) {
	if (seconds === undefined || seconds < 0 || !count || count < 0)
		return undefined;
	return (1000 * seconds) / count;
}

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
	playbackFrame(rms: number, track: Receiver) {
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
	async #sampleReceiver(track: Receiver) {
		// Speech attributes can change before the browser resolves getStats.
		const turnId = this.#turnId;
		const stats = await track.getRTCStatsReport();
		stats?.forEach((entry) => {
			if (entry.type !== "inbound-rtp") return;
			const row = inboundAudio.safeParse(entry).data;
			if (!row) return;
			const output = row.playoutId
				? audioPlayout.safeParse(stats.get(row.playoutId)).data
				: undefined;
			this.record("receiver", {
				turnId,
				jitterMs: row.jitter === undefined ? undefined : row.jitter * 1000,
				packetsLost: row.packetsLost,
				concealedSamples: row.concealedSamples,
				meanJitterBufferMs: meanMilliseconds(
					row.jitterBufferDelay,
					row.jitterBufferEmittedCount,
				),
				// Audio decode counters are optional. Never infer them from packet timings.
				meanDecodeMs: meanMilliseconds(row.totalDecodeTime, row.framesDecoded),
				meanPlayoutMs: output
					? meanMilliseconds(output.totalPlayoutDelay, output.totalSamplesCount)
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
