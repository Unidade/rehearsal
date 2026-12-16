import { describe, expect, it, vi } from "vitest";
import {
	classifyRehearsalMicrophonePreviewFailure,
	createRehearsalMicrophonePreviewRequestKey,
	isRehearsalMicrophonePreviewDeviceMissing,
	isRehearsalMicrophonePreviewRetryOffered,
	isRehearsalPreparationStartAllowed,
	listRehearsalMicrophonePreviewInputs,
	openRehearsalMicrophonePreviewCapture,
	REHEARSAL_MICROPHONE_PREVIEW_CHOICE_KIND as CHOICE_KIND,
	REHEARSAL_MICROPHONE_PREVIEW_STATUS as STATUS,
	type RehearsalMicrophonePreviewCapture,
	type RehearsalMicrophonePreviewDeviceInfo,
	type RehearsalMicrophonePreviewInput,
	type RehearsalMicrophonePreviewStatus,
	type RehearsalMicrophonePreviewTrack,
	resolveRehearsalMicrophonePreviewSelection,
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

	it.each([STATUS.DENIED, STATUS.UNAVAILABLE, STATUS.BUSY] as const)(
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
		["NotReadableError", STATUS.BUSY],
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
		).toEqual([
			STATUS.DENIED,
			STATUS.UNAVAILABLE,
			STATUS.BUSY,
			STATUS.ENDED,
			STATUS.MUTED,
		]);
	});
});

const BUILT_IN = {
	kind: "audioinput",
	deviceId: "built-in",
	label: "Microfone interno",
};
const USB = { kind: "audioinput", deviceId: "usb-mic", label: "Microfone USB" };
const BUILT_IN_INPUT = { deviceId: BUILT_IN.deviceId, label: BUILT_IN.label };
const USB_INPUT = { deviceId: USB.deviceId, label: USB.label };

describe("listRehearsalMicrophonePreviewInputs", () => {
	it("offers only inputs the browser lets the Student request", () => {
		expect(
			listRehearsalMicrophonePreviewInputs([
				{ kind: "audioinput", deviceId: "", label: "" },
				BUILT_IN,
				{ kind: "videoinput", deviceId: "camera", label: "Câmera" },
				{ kind: "audiooutput", deviceId: "speakers", label: "Alto-falantes" },
				USB,
				BUILT_IN,
			]),
		).toEqual([BUILT_IN_INPUT, USB_INPUT]);
	});
});

describe("resolveRehearsalMicrophonePreviewSelection", () => {
	it("offers the browser default first even while a device is chosen", () => {
		const selection = resolveRehearsalMicrophonePreviewSelection({
			inputs: [BUILT_IN_INPUT, USB_INPUT],
			requestedDeviceId: USB.deviceId,
			capturedDeviceId: USB.deviceId,
		});
		expect(selection.choices).toEqual([
			{ kind: CHOICE_KIND.BROWSER_DEFAULT, value: "", label: "" },
			{
				kind: CHOICE_KIND.LISTED_INPUT,
				value: BUILT_IN.deviceId,
				label: BUILT_IN.label,
			},
			{ kind: CHOICE_KIND.LISTED_INPUT, value: USB.deviceId, label: USB.label },
		]);
		expect(selection.requestedValue).toBe(USB.deviceId);
		expect(selection.capturedInput).toBeNull();
	});

	it("keeps a default request selected and names the input it opened", () => {
		const selection = resolveRehearsalMicrophonePreviewSelection({
			inputs: [BUILT_IN_INPUT, USB_INPUT],
			requestedDeviceId: null,
			capturedDeviceId: BUILT_IN.deviceId,
		});
		expect(selection.requestedValue).toBe("");
		expect(selection.capturedInput).toEqual(BUILT_IN_INPUT);
	});

	it("names no captured input the browser does not list", () => {
		expect(
			resolveRehearsalMicrophonePreviewSelection({
				inputs: [USB_INPUT],
				requestedDeviceId: null,
				capturedDeviceId: "default",
			}).capturedInput,
		).toBeNull();
	});

	it("keeps a chosen device visible while the browser does not list it", () => {
		const selection = resolveRehearsalMicrophonePreviewSelection({
			inputs: [BUILT_IN_INPUT],
			requestedDeviceId: USB.deviceId,
			capturedDeviceId: null,
		});
		expect(selection.requestedValue).toBe(USB.deviceId);
		expect(selection.choices.map(({ kind, value }) => [kind, value])).toEqual([
			[CHOICE_KIND.BROWSER_DEFAULT, ""],
			[CHOICE_KIND.LISTED_INPUT, BUILT_IN.deviceId],
			[CHOICE_KIND.UNLISTED_REQUEST, USB.deviceId],
		]);
	});
});

class FakePreviewTrack extends EventTarget {
	readyState: MediaStreamTrackState = "live";
	muted = false;
	enabled = true;
	readonly deviceId: string;

	constructor(deviceId: string) {
		super();
		this.deviceId = deviceId;
	}

	getSettings() {
		return { deviceId: this.deviceId };
	}

	stop() {
		this.readyState = "ended";
	}
}

interface Deferred<T> {
	promise: Promise<T>;
	resolve(value: T): void;
	reject(reason: DOMException): void;
}

function deferred<T>(): Deferred<T> {
	let resolve!: (value: T) => void;
	let reject!: (reason: DOMException) => void;
	const promise = new Promise<T>((fulfil, fail) => {
		resolve = fulfil;
		reject = fail;
	});
	return { promise, resolve, reject };
}

interface FakePreviewStream {
	getAudioTracks(): FakePreviewTrack[];
	getTracks(): FakePreviewTrack[];
}

type FakePreviewCapture = RehearsalMicrophonePreviewCapture<FakePreviewTrack>;
type FakePreviewDevices = RehearsalMicrophonePreviewDeviceInfo[];
type FakePreviewInputs = RehearsalMicrophonePreviewInput[];

function streamOf(track: FakePreviewTrack): FakePreviewStream {
	return { getAudioTracks: () => [track], getTracks: () => [track] };
}

/** Lets every pending promise reaction run. */
function settle() {
	return new Promise<void>((resolve) => setTimeout(resolve, 0));
}

function openFakePreviewCapture(deviceId: string | null = null) {
	const deviceChanges = new EventTarget();
	const captures: Deferred<FakePreviewStream>[] = [];
	const listings: Deferred<FakePreviewDevices>[] = [];
	const media = {
		getUserMedia: vi.fn((_constraints: MediaStreamConstraints) => {
			const capture = deferred<FakePreviewStream>();
			captures.push(capture);
			return capture.promise;
		}),
		enumerateDevices: vi.fn(() => {
			const listing = deferred<FakePreviewDevices>();
			listings.push(listing);
			return listing.promise;
		}),
		addEventListener: (type: "devicechange", listener: () => void) =>
			deviceChanges.addEventListener(type, listener),
		removeEventListener: (type: "devicechange", listener: () => void) =>
			deviceChanges.removeEventListener(type, listener),
	};
	const listeners = {
		onCaptureChange: vi.fn<(capture: FakePreviewCapture) => void>(),
		onTrackChange: vi.fn<() => void>(),
		onInputsChange: vi.fn<(inputs: FakePreviewInputs) => void>(),
		onRequestedDeviceMissing: vi.fn<() => void>(),
	};
	const requestKey = createRehearsalMicrophonePreviewRequestKey(deviceId, 0);
	const release = openRehearsalMicrophonePreviewCapture<FakePreviewTrack>({
		media,
		requestKey,
		deviceId,
		...listeners,
	});
	return {
		...listeners,
		media,
		captures,
		listings,
		requestKey,
		release,
		changeDevices: () => deviceChanges.dispatchEvent(new Event("devicechange")),
		requestedAudio: () => media.getUserMedia.mock.lastCall?.[0].audio,
		/** The status the hook would show now. */
		status: () =>
			resolveRehearsalMicrophonePreviewStatus(
				requestKey,
				listeners.onCaptureChange.mock.lastCall?.[0] ?? null,
			),
	};
}

describe("openRehearsalMicrophonePreviewCapture", () => {
	it("lists the other inputs when the default device is busy, without a second capture", async () => {
		const preview = openFakePreviewCapture();
		await settle();
		expect(preview.media.getUserMedia).toHaveBeenCalledOnce();
		expect(preview.requestedAudio()).not.toHaveProperty("deviceId");

		preview.captures[0]?.reject(
			new DOMException("Could not start audio source", "NotReadableError"),
		);
		await settle();
		expect(preview.status()).toBe(STATUS.BUSY);

		preview.listings[0]?.resolve([
			{ kind: "audioinput", deviceId: "", label: "" },
			BUILT_IN,
			USB,
		]);
		await settle();
		expect(preview.onInputsChange).toHaveBeenCalledExactlyOnceWith([
			BUILT_IN_INPUT,
			USB_INPUT,
		]);
		expect(preview.media.getUserMedia).toHaveBeenCalledOnce();
		expect(preview.status()).toBe(STATUS.BUSY);
		preview.release();
	});

	it("keeps a busy chosen device instead of forgetting it", async () => {
		const preview = openFakePreviewCapture(USB.deviceId);
		await settle();
		expect(preview.requestedAudio()).toMatchObject({
			deviceId: { exact: USB.deviceId },
		});
		preview.captures[0]?.reject(new DOMException("", "NotReadableError"));
		await settle();
		preview.listings[0]?.resolve([BUILT_IN, USB]);
		await settle();

		expect(preview.onRequestedDeviceMissing).not.toHaveBeenCalled();
		expect(preview.status()).toBe(STATUS.BUSY);
		expect(preview.onInputsChange).toHaveBeenCalledExactlyOnceWith([
			BUILT_IN_INPUT,
			USB_INPUT,
		]);
		preview.release();
	});

	it("lists inputs after a denial too, which hide their ids until a grant", async () => {
		const preview = openFakePreviewCapture();
		await settle();
		preview.captures[0]?.reject(new DOMException("", "NotAllowedError"));
		await settle();
		preview.listings[0]?.resolve([
			{ kind: "audioinput", deviceId: "", label: "" },
		]);
		await settle();

		expect(preview.status()).toBe(STATUS.DENIED);
		expect(preview.onInputsChange).toHaveBeenCalledExactlyOnceWith([]);
		expect(preview.media.getUserMedia).toHaveBeenCalledOnce();
		preview.release();
	});

	it("keeps the failure and the last list when the browser cannot list inputs", async () => {
		const preview = openFakePreviewCapture();
		await settle();
		preview.captures[0]?.reject(new DOMException("", "NotReadableError"));
		await settle();
		preview.listings[0]?.reject(new DOMException("", "InvalidStateError"));
		await settle();
		expect(preview.status()).toBe(STATUS.BUSY);
		expect(preview.onInputsChange).not.toHaveBeenCalled();

		preview.media.enumerateDevices.mockImplementation(() => {
			throw new TypeError("enumerateDevices is not available");
		});
		preview.changeDevices();
		await settle();
		expect(preview.status()).toBe(STATUS.BUSY);
		expect(preview.onInputsChange).not.toHaveBeenCalled();
		preview.release();
	});

	it("asks for the browser default when the chosen device is gone", async () => {
		const preview = openFakePreviewCapture(USB.deviceId);
		await settle();
		preview.captures[0]?.reject(new DOMException("", "OverconstrainedError"));
		await settle();

		expect(preview.onRequestedDeviceMissing).toHaveBeenCalledOnce();
		expect(preview.status()).toBe(STATUS.PENDING);
		preview.release();
	});

	it("does not ask for permission when released before it starts", async () => {
		const preview = openFakePreviewCapture();
		preview.release();
		await settle();
		preview.changeDevices();
		await settle();

		expect(preview.media.getUserMedia).not.toHaveBeenCalled();
		expect(preview.media.enumerateDevices).not.toHaveBeenCalled();
	});

	it("stops a stream that arrives after release and publishes nothing", async () => {
		const preview = openFakePreviewCapture();
		await settle();
		preview.release();
		const late = new FakePreviewTrack(BUILT_IN.deviceId);
		preview.captures[0]?.resolve(streamOf(late));
		await settle();

		expect(late.readyState).toBe("ended");
		expect(preview.onCaptureChange).toHaveBeenCalledOnce();
		expect(preview.status()).toBe(STATUS.PENDING);
		expect(preview.media.enumerateDevices).not.toHaveBeenCalled();
	});

	it("ignores a failure that arrives after release", async () => {
		const preview = openFakePreviewCapture(USB.deviceId);
		await settle();
		preview.release();
		preview.captures[0]?.reject(new DOMException("", "OverconstrainedError"));
		await settle();

		expect(preview.onRequestedDeviceMissing).not.toHaveBeenCalled();
		expect(preview.onCaptureChange).toHaveBeenCalledOnce();
		expect(preview.media.enumerateDevices).not.toHaveBeenCalled();
	});

	it("publishes only the newest list of inputs", async () => {
		const preview = openFakePreviewCapture();
		await settle();
		const track = new FakePreviewTrack(BUILT_IN.deviceId);
		preview.captures[0]?.resolve(streamOf(track));
		await settle();
		expect(preview.status()).toBe(STATUS.LIVE);
		preview.changeDevices();
		await settle();
		expect(preview.listings).toHaveLength(2);

		preview.listings[1]?.resolve([BUILT_IN, USB]);
		await settle();
		preview.listings[0]?.resolve([BUILT_IN]);
		await settle();

		expect(preview.onInputsChange).toHaveBeenCalledExactlyOnceWith([
			BUILT_IN_INPUT,
			USB_INPUT,
		]);
		preview.release();
		expect(track.readyState).toBe("ended");
	});

	it("ignores a list of inputs that arrives after release", async () => {
		const preview = openFakePreviewCapture();
		await settle();
		preview.captures[0]?.resolve(
			streamOf(new FakePreviewTrack(BUILT_IN.deviceId)),
		);
		await settle();
		preview.release();
		preview.listings[0]?.resolve([BUILT_IN, USB]);
		await settle();

		expect(preview.onInputsChange).not.toHaveBeenCalled();
	});

	it("follows the captured track and lists inputs again when it ends", async () => {
		const preview = openFakePreviewCapture();
		await settle();
		const track = new FakePreviewTrack(USB.deviceId);
		preview.captures[0]?.resolve(streamOf(track));
		await settle();
		expect(preview.media.enumerateDevices).toHaveBeenCalledOnce();

		track.muted = true;
		track.dispatchEvent(new Event("mute"));
		expect(preview.onTrackChange).toHaveBeenCalledOnce();
		expect(preview.status()).toBe(STATUS.MUTED);

		track.readyState = "ended";
		track.dispatchEvent(new Event("ended"));
		await settle();
		expect(preview.onTrackChange).toHaveBeenCalledTimes(2);
		expect(preview.status()).toBe(STATUS.ENDED);
		expect(preview.media.enumerateDevices).toHaveBeenCalledTimes(2);

		preview.release();
		track.dispatchEvent(new Event("unmute"));
		expect(preview.onTrackChange).toHaveBeenCalledTimes(2);
		expect(preview.media.getUserMedia).toHaveBeenCalledOnce();
	});

	it("reports an unavailable preview where the browser cannot capture", () => {
		const onCaptureChange = vi.fn();
		const release = openRehearsalMicrophonePreviewCapture({
			media: undefined,
			requestKey: "0:",
			deviceId: null,
			onCaptureChange,
			onTrackChange: vi.fn(),
			onInputsChange: vi.fn(),
			onRequestedDeviceMissing: vi.fn(),
		});

		expect(onCaptureChange).toHaveBeenCalledExactlyOnceWith({
			requestKey: "0:",
			track: null,
			failure: STATUS.UNAVAILABLE,
		});
		release();
	});
});
