import { describe, expect, it } from "vitest";
import {
	classifyRehearsalMicrophonePreviewFailure,
	createRehearsalMicrophonePreviewRequestKey,
	isRehearsalMicrophonePreviewDeviceMissing,
	isRehearsalMicrophonePreviewRetryOffered,
	isRehearsalPreparationStartAllowed,
	REHEARSAL_MICROPHONE_PREVIEW_STATUS as STATUS,
	type RehearsalMicrophonePreviewStatus,
	type RehearsalMicrophonePreviewTrack,
	resolveRehearsalMicrophonePreviewStatus,
} from "./rehearsal-microphone-preview";

const LIVE_TRACK: RehearsalMicrophonePreviewTrack = {
	readyState: "live",
	muted: false,
	enabled: true,
};
const KEY = createRehearsalMicrophonePreviewRequestKey("usb-mic", 0);

function statusOf(track: Partial<RehearsalMicrophonePreviewTrack>) {
	return resolveRehearsalMicrophonePreviewStatus(KEY, {
		requestKey: KEY,
		track: { ...LIVE_TRACK, ...track },
		failure: null,
	});
}

function allowsVoiceStart(
	microphonePreviewStatus: RehearsalMicrophonePreviewStatus,
) {
	return isRehearsalPreparationStartAllowed({
		voiceAvailable: true,
		microphonePreviewStatus,
	});
}

describe("resolveRehearsalMicrophonePreviewStatus", () => {
	it("allows a voice start only from a live, unmuted track", () => {
		expect(statusOf({})).toBe(STATUS.LIVE);
		expect(allowsVoiceStart(statusOf({}))).toBe(true);
	});

	it("is pending while released, not yet requested or awaiting permission", () => {
		expect(resolveRehearsalMicrophonePreviewStatus(null, null)).toBe(
			STATUS.PENDING,
		);
		expect(resolveRehearsalMicrophonePreviewStatus(KEY, null)).toBe(
			STATUS.PENDING,
		);
		expect(
			resolveRehearsalMicrophonePreviewStatus(KEY, {
				requestKey: KEY,
				track: null,
				failure: null,
			}),
		).toBe(STATUS.PENDING);
		expect(allowsVoiceStart(STATUS.PENDING)).toBe(false);
	});

	it.each([STATUS.DENIED, STATUS.UNAVAILABLE] as const)(
		"blocks a %s capture",
		(failure) => {
			const status = resolveRehearsalMicrophonePreviewStatus(KEY, {
				requestKey: KEY,
				track: null,
				failure,
			});
			expect(status).toBe(failure);
			expect(allowsVoiceStart(status)).toBe(false);
		},
	);

	it("blocks a muted or disabled track", () => {
		expect(statusOf({ muted: true })).toBe(STATUS.MUTED);
		expect(statusOf({ enabled: false })).toBe(STATUS.MUTED);
		expect(allowsVoiceStart(STATUS.MUTED)).toBe(false);
	});

	it("blocks an ended track even if it was never muted", () => {
		expect(statusOf({ readyState: "ended" })).toBe(STATUS.ENDED);
		expect(allowsVoiceStart(STATUS.ENDED)).toBe(false);
	});

	it("blocks a live track that belongs to the previous device while switching", () => {
		const status = resolveRehearsalMicrophonePreviewStatus(
			createRehearsalMicrophonePreviewRequestKey("headset", 0),
			{ requestKey: KEY, track: LIVE_TRACK, failure: null },
		);
		expect(status).toBe(STATUS.SWITCHING);
		expect(allowsVoiceStart(status)).toBe(false);
	});

	it("reopens the same device on retry instead of keeping the ended capture", () => {
		const retryKey = createRehearsalMicrophonePreviewRequestKey("usb-mic", 1);
		expect(retryKey).not.toBe(KEY);
		const ended = {
			requestKey: KEY,
			track: { ...LIVE_TRACK, readyState: "ended" as const },
			failure: null,
		};
		expect(resolveRehearsalMicrophonePreviewStatus(retryKey, ended)).toBe(
			STATUS.SWITCHING,
		);
		expect(
			resolveRehearsalMicrophonePreviewStatus(retryKey, {
				requestKey: retryKey,
				track: LIVE_TRACK,
				failure: null,
			}),
		).toBe(STATUS.LIVE);
	});

	it("waits for a fresh capture after a failed start releases the preview", () => {
		const live = { requestKey: KEY, track: LIVE_TRACK, failure: null };
		expect(resolveRehearsalMicrophonePreviewStatus(null, live)).toBe(
			STATUS.PENDING,
		);
		const released = {
			...live,
			track: { ...LIVE_TRACK, readyState: "ended" as const },
		};
		expect(resolveRehearsalMicrophonePreviewStatus(KEY, released)).toBe(
			STATUS.ENDED,
		);
		expect(resolveRehearsalMicrophonePreviewStatus(KEY, null)).toBe(
			STATUS.PENDING,
		);
		expect(resolveRehearsalMicrophonePreviewStatus(KEY, live)).toBe(
			STATUS.LIVE,
		);
	});
});

describe("isRehearsalPreparationStartAllowed", () => {
	it.each(Object.values(STATUS))(
		"never gates a text-only Room on the microphone (%s)",
		(microphonePreviewStatus) => {
			expect(
				isRehearsalPreparationStartAllowed({
					voiceAvailable: false,
					microphonePreviewStatus,
				}),
			).toBe(true);
		},
	);
});

describe("microphone preview failures", () => {
	it.each([
		["NotAllowedError", STATUS.DENIED],
		["SecurityError", STATUS.DENIED],
		["NotReadableError", STATUS.UNAVAILABLE],
		["NotFoundError", STATUS.UNAVAILABLE],
	] as const)("classifies %s as %s", (name, failure) => {
		expect(classifyRehearsalMicrophonePreviewFailure(name)).toBe(failure);
	});

	it("treats a non-DOM error as unavailable", () => {
		expect(classifyRehearsalMicrophonePreviewFailure("")).toBe(
			STATUS.UNAVAILABLE,
		);
	});

	it("recognizes a remembered device that no longer exists", () => {
		expect(
			isRehearsalMicrophonePreviewDeviceMissing("OverconstrainedError"),
		).toBe(true);
		expect(isRehearsalMicrophonePreviewDeviceMissing("NotAllowedError")).toBe(
			false,
		);
	});

	it("offers a retry only where the Student must act", () => {
		expect(
			Object.values(STATUS).filter(isRehearsalMicrophonePreviewRetryOffered),
		).toEqual([STATUS.DENIED, STATUS.UNAVAILABLE, STATUS.ENDED, STATUS.MUTED]);
	});
});
