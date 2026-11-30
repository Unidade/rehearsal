import { describe, expect, it, vi } from "vitest";
import {
	streamLiveAgentTranscript,
	type LiveAgentTranscriptTurn,
} from "./live-agent-transcript";

function createLiveAgentTranscriptReader(
	chunks: string[],
	isFinal: string | undefined,
) {
	return {
		info: {
			id: "stream-1",
			attributes:
				isFinal === undefined
					? undefined
					: { "lk.transcription_final": isFinal },
		},
		async *[Symbol.asyncIterator]() {
			for (const chunk of chunks) yield chunk;
		},
	};
}

function startLiveAgentTranscriptTestStream(
	reader: ReturnType<typeof createLiveAgentTranscriptReader>,
	senderIdentity: string,
) {
	const progress: LiveAgentTranscriptTurn[] = [];
	const result = streamLiveAgentTranscript({
		reader,
		senderIdentity,
		studentIdentity: "student-1",
		onTurnProgress: (turn) => progress.push(turn),
	});
	return { progress, result };
}

/**
 * A reader that hands out one chunk per `release()`, so a test can observe the
 * transcript while the stream is still open, exactly as the Student would.
 */
function createPausedLiveAgentTranscriptReader() {
	const pendingChunks: Array<{ chunk: string } | { error: Error } | null> = [];
	let wakeReader: (() => void) | null = null;
	const push = (entry: { chunk: string } | { error: Error } | null) => {
		pendingChunks.push(entry);
		wakeReader?.();
		wakeReader = null;
	};
	return {
		reader: {
			info: { id: "paused-stream", attributes: { "lk.transcription_final": "false" } },
			async *[Symbol.asyncIterator]() {
				for (;;) {
					while (pendingChunks.length === 0) {
						await new Promise<void>((resolve) => {
							wakeReader = resolve;
						});
					}
					const entry = pendingChunks.shift();
					if (entry === null || entry === undefined) return;
					if ("error" in entry) throw entry.error;
					yield entry.chunk;
				}
			},
		},
		release: (chunk: string) => push({ chunk }),
		fail: (error: Error) => push({ error }),
		close: () => push(null),
	};
}

const settleLiveAgentTranscriptReader = () =>
	new Promise((resolve) => setTimeout(resolve, 0));

describe("streamLiveAgentTranscript", () => {
	it("shows each chunk while the Stakeholder's stream is still open", async () => {
		const paused = createPausedLiveAgentTranscriptReader();
		const progress: LiveAgentTranscriptTurn[] = [];
		let settled = false;
		const result = streamLiveAgentTranscript({
			reader: paused.reader,
			senderIdentity: "agent-1",
			studentIdentity: "student-1",
			onTurnProgress: (turn) => progress.push(turn),
		}).finally(() => {
			settled = true;
		});

		paused.release("Bom ");
		await settleLiveAgentTranscriptReader();
		expect(progress.map((turn) => turn.content)).toEqual(["Bom"]);
		expect(settled).toBe(false);

		paused.release("dia");
		await settleLiveAgentTranscriptReader();
		expect(progress.map((turn) => turn.content)).toEqual(["Bom", "Bom dia"]);
		expect(settled).toBe(false);

		paused.close();
		await expect(result).resolves.toMatchObject({ content: "Bom dia" });
	});

	it("keeps the incomplete turn already shown when the stream fails mid-reply", async () => {
		const paused = createPausedLiveAgentTranscriptReader();
		const progress: LiveAgentTranscriptTurn[] = [];
		const result = streamLiveAgentTranscript({
			reader: paused.reader,
			senderIdentity: "agent-1",
			studentIdentity: "student-1",
			onTurnProgress: (turn) => progress.push(turn),
		});

		paused.release("Precisamos de ");
		await settleLiveAgentTranscriptReader();
		paused.fail(new Error("Agent left the room"));

		await expect(result).rejects.toThrow("Agent left the room");
		expect(progress.at(-1)).toEqual({
			id: "paused-stream",
			role: "assistant",
			content: "Precisamos de",
		});
	});

	it("delivers a completed Agent delta stream without a final attribute", async () => {
		const { result } = startLiveAgentTranscriptTestStream(
			createLiveAgentTranscriptReader(["Stakeholder reply"], "false"),
			"agent-1",
		);
		await expect(result).resolves.toEqual({
			id: "stream-1",
			role: "assistant",
			content: "Stakeholder reply",
		});
	});

	/**
	 * The Agent paces this stream to the reply it is speaking, so buffering it to
	 * completion is what leaves the Student watching the avatar talk to an empty
	 * transcript.
	 */
	it("reports the Stakeholder reply as it is spoken", async () => {
		const { progress, result } = startLiveAgentTranscriptTestStream(
			createLiveAgentTranscriptReader(["Bom ", "dia, ", "tudo bem?"], "false"),
			"agent-1",
		);
		await result;

		expect(progress.map((turn) => turn.content)).toEqual([
			"Bom",
			"Bom dia,",
			"Bom dia, tudo bem?",
		]);
		expect(progress.every((turn) => turn.id === "stream-1")).toBe(true);
		expect(progress.every((turn) => turn.role === "assistant")).toBe(true);
	});

	it("delivers only final Student transcription streams", async () => {
		const interim = startLiveAgentTranscriptTestStream(
			createLiveAgentTranscriptReader(["interim"], "false"),
			"student-1",
		);
		await expect(interim.result).resolves.toBeNull();
		expect(interim.progress).toEqual([]);

		const final = startLiveAgentTranscriptTestStream(
			createLiveAgentTranscriptReader(["final question"], "true"),
			"student-1",
		);
		await expect(final.result).resolves.toEqual({
			id: "stream-1",
			role: "user",
			content: "final question",
		});
	});

	it("ignores empty completed streams", async () => {
		const { progress, result } = startLiveAgentTranscriptTestStream(
			createLiveAgentTranscriptReader(["   "], undefined),
			"agent-1",
		);
		await expect(result).resolves.toBeNull();
		expect(progress).toEqual([]);
	});

	it("does not repeat a revision that added no visible text", async () => {
		const onTurnProgress = vi.fn();
		await streamLiveAgentTranscript({
			reader: createLiveAgentTranscriptReader(["Olá", "", "  "], "false"),
			senderIdentity: "agent-1",
			studentIdentity: "student-1",
			onTurnProgress,
		});
		expect(onTurnProgress).toHaveBeenCalledTimes(1);
		expect(onTurnProgress).toHaveBeenCalledWith({
			id: "stream-1",
			role: "assistant",
			content: "Olá",
		});
	});
});
