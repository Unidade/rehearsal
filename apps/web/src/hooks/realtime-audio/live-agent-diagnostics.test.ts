import { afterEach, expect, it, vi } from "vitest";
import { LiveAgentDiagnostics } from "./live-agent-diagnostics";

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

it("bounds outstanding acknowledgements and ignores stale events after close", () => {
	const log = vi.spyOn(console, "info").mockImplementation(() => {});
	try {
		const diagnostics = new LiveAgentDiagnostics("attempt", performance.now());
		for (let i = 0; i < 66; i++) diagnostics.sent(String(i));
		diagnostics.acknowledged("0");
		diagnostics.acknowledged("65");
		diagnostics.acknowledged("65");
		diagnostics.close();
		diagnostics.acknowledged("64");
		expect(log).toHaveBeenCalledTimes(2);
		expect(JSON.parse(log.mock.calls[0][0])).toMatchObject({
			stage: "typed_ack",
			clientMessageId: "65",
		});
		expect(JSON.parse(log.mock.calls[1][0])).toMatchObject({
			stage: "closed",
			pendingAcks: 63,
		});
	} finally {
		log.mockRestore();
	}
});
it("isolates a broken console sink", () => {
	const log = vi.spyOn(console, "info").mockImplementation(() => {
		throw new Error();
	});
	try {
		const diagnostics = new LiveAgentDiagnostics("attempt", performance.now());
		expect(() => diagnostics.speechCreated("speech_123")).not.toThrow();
		expect(() => diagnostics.close()).not.toThrow();
	} finally {
		log.mockRestore();
	}
});

it("keeps delayed receiver samples on the originating turn and excludes raw stats", async () => {
	const sink = vi.spyOn(console, "info").mockImplementation(() => {});
	const diagnostics = new LiveAgentDiagnostics("session", performance.now());
	const report = new Map([
		[
			"audio",
			{
				type: "inbound-rtp",
				kind: "audio",
				playoutId: "output",
				jitterBufferDelay: 2,
				jitterBufferEmittedCount: 100,
				totalDecodeTime: 0.5,
				framesDecoded: 100,
				privateField: "private",
			},
		],
		[
			"output",
			{ type: "media-playout", totalPlayoutDelay: 0.3, totalSamplesCount: 100 },
		],
		[
			"video",
			{
				type: "inbound-rtp",
				kind: "video",
				framesDecoded: 1,
				totalDecodeTime: 1,
			},
		],
	]);
	diagnostics.speechCreated("first");
	diagnostics.playbackFrame(0.1, {
		getRTCStatsReport: async () => report,
	});
	diagnostics.speechCreated("second");
	await Promise.resolve();
	const records = sink.mock.calls.map(([line]) => JSON.parse(line));
	expect(records.filter((row) => row.stage === "receiver")).toEqual([
		expect.objectContaining({
			turnId: "first",
			meanDecodeMs: 5,
			meanPlayoutMs: 3,
			meanJitterBufferMs: 20,
		}),
	]);
	expect(JSON.stringify(records)).not.toContain("private");
	diagnostics.close();
});

it("samples sustained playback once and ignores stats that arrive after close", async () => {
	vi.stubGlobal("document", { visibilityState: "visible" });
	const sink = vi.spyOn(console, "info").mockImplementation(() => {});
	const diagnostics = new LiveAgentDiagnostics("session", performance.now());
	const track = {
		getRTCStatsReport: vi.fn(
			async () => new Map([["audio", { type: "inbound-rtp" }]]),
		),
	};
	for (let i = 0; i < 600; i++) diagnostics.playbackFrame(0.1, track);
	diagnostics.close();
	await Promise.resolve();
	expect(track.getRTCStatsReport).toHaveBeenCalledOnce();
	expect(sink.mock.calls.map(([line]) => JSON.parse(line).stage)).toEqual([
		"first_playback_frame",
		"closed",
	]);
});

it("omits unavailable or empty audio counters", async () => {
	const sink = vi.spyOn(console, "info").mockImplementation(() => {});
	const diagnostics = new LiveAgentDiagnostics("session", performance.now());
	const report = new Map([
		[
			"a",
			{
				type: "inbound-rtp",
				playoutId: "missing",
				framesDecoded: 0,
				totalDecodeTime: 1,
				jitterBufferEmittedCount: 0,
			},
		],
	]);
	diagnostics.playbackFrame(0.1, {
		getRTCStatsReport: async () => report,
	});
	await Promise.resolve();
	const receiver = JSON.parse(sink.mock.calls[1][0]);
	expect(receiver.stage).toBe("receiver");
	for (const field of [
		"meanJitterBufferMs",
		"meanDecodeMs",
		"meanPlayoutMs",
		"jitterMs",
	])
		expect(receiver).not.toHaveProperty(field);
	diagnostics.close();
});
