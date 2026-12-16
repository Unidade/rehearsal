/**
 * Readiness of the microphone preview on the preparation screen. A voice
 * Rehearsal may start only while the preview holds a live, unmuted track for
 * the device currently requested. Signal amplitude is feedback, never a gate:
 * a quiet room or a quiet Student is still a working microphone.
 */
export const REHEARSAL_MICROPHONE_PREVIEW_STATUS = {
	/** Nothing captured yet: the browser is asking for permission or opening the device. */
	PENDING: "pending",
	/** The Student or the browser refused access. */
	DENIED: "denied",
	/** No device could be opened. */
	UNAVAILABLE: "unavailable",
	/** Access was granted, but the system or another application would not release the device. */
	BUSY: "busy",
	/** The captured device went away. */
	ENDED: "ended",
	/** The device is open, but the system or hardware is withholding its audio. */
	MUTED: "muted",
	/** A different device or a retry was requested; the current track is stale. */
	SWITCHING: "switching",
	/** A live, unmuted track for the requested device. */
	LIVE: "live",
} as const;

export type RehearsalMicrophonePreviewStatus =
	(typeof REHEARSAL_MICROPHONE_PREVIEW_STATUS)[keyof typeof REHEARSAL_MICROPHONE_PREVIEW_STATUS];

export type RehearsalMicrophonePreviewFailure =
	| typeof REHEARSAL_MICROPHONE_PREVIEW_STATUS.DENIED
	| typeof REHEARSAL_MICROPHONE_PREVIEW_STATUS.UNAVAILABLE
	| typeof REHEARSAL_MICROPHONE_PREVIEW_STATUS.BUSY;

/** The part of a MediaStreamTrack that decides readiness. */
export interface RehearsalMicrophonePreviewTrack {
	readonly readyState: MediaStreamTrackState;
	readonly muted: boolean;
	readonly enabled: boolean;
}

/** One capture request and what it produced so far. */
export interface RehearsalMicrophonePreviewCapture<
	Track extends
		RehearsalMicrophonePreviewTrack = RehearsalMicrophonePreviewTrack,
> {
	readonly requestKey: string;
	readonly track: Track | null;
	readonly failure: RehearsalMicrophonePreviewFailure | null;
}

/**
 * Identifies one capture request. A retry of the same device gets a new key,
 * so the preview reopens it even though the device choice did not change.
 */
export function createRehearsalMicrophonePreviewRequestKey(
	deviceId: string | null,
	attempt: number,
) {
	return `${attempt}:${deviceId ?? ""}`;
}

export function resolveRehearsalMicrophonePreviewStatus(
	requestKey: string | null,
	capture: RehearsalMicrophonePreviewCapture | null,
): RehearsalMicrophonePreviewStatus {
	if (requestKey === null || capture === null) {
		return REHEARSAL_MICROPHONE_PREVIEW_STATUS.PENDING;
	}
	if (capture.requestKey !== requestKey) {
		return REHEARSAL_MICROPHONE_PREVIEW_STATUS.SWITCHING;
	}
	if (capture.failure) return capture.failure;
	const { track } = capture;
	if (!track) return REHEARSAL_MICROPHONE_PREVIEW_STATUS.PENDING;
	if (track.readyState !== "live") {
		return REHEARSAL_MICROPHONE_PREVIEW_STATUS.ENDED;
	}
	if (track.muted || !track.enabled) {
		return REHEARSAL_MICROPHONE_PREVIEW_STATUS.MUTED;
	}
	return REHEARSAL_MICROPHONE_PREVIEW_STATUS.LIVE;
}

/** Maps a getUserMedia rejection to what the Student can do about it. */
export function classifyRehearsalMicrophonePreviewFailure(
	name: string,
): RehearsalMicrophonePreviewFailure {
	switch (name) {
		case "NotAllowedError":
		case "SecurityError":
			return REHEARSAL_MICROPHONE_PREVIEW_STATUS.DENIED;
		case "NotReadableError":
			return REHEARSAL_MICROPHONE_PREVIEW_STATUS.BUSY;
		default:
			return REHEARSAL_MICROPHONE_PREVIEW_STATUS.UNAVAILABLE;
	}
}

/** A remembered device that no longer exists falls back to the browser default. */
export function isRehearsalMicrophonePreviewDeviceMissing(name: string) {
	return name === "OverconstrainedError" || name === "NotFoundError";
}

/** Waiting states resolve on their own; every other blocked state needs the Student. */
export function isRehearsalMicrophonePreviewRetryOffered(
	status: RehearsalMicrophonePreviewStatus,
) {
	return (
		status !== REHEARSAL_MICROPHONE_PREVIEW_STATUS.PENDING &&
		status !== REHEARSAL_MICROPHONE_PREVIEW_STATUS.SWITCHING &&
		status !== REHEARSAL_MICROPHONE_PREVIEW_STATUS.LIVE
	);
}

/** Text-only Rooms never consult the microphone. */
export function isRehearsalPreparationStartAllowed({
	voiceAvailable,
	microphonePreviewStatus,
}: {
	voiceAvailable: boolean;
	microphonePreviewStatus: RehearsalMicrophonePreviewStatus;
}) {
	return (
		!voiceAvailable ||
		microphonePreviewStatus === REHEARSAL_MICROPHONE_PREVIEW_STATUS.LIVE
	);
}

/** What enumerateDevices reports about one device. */
export interface RehearsalMicrophonePreviewDeviceInfo {
	readonly kind: string;
	readonly deviceId: string;
	readonly label: string;
}

/** A microphone the browser lets the Student request by id. */
export interface RehearsalMicrophonePreviewInput {
	readonly deviceId: string;
	/** Empty while the browser withholds labels. */
	readonly label: string;
}

/**
 * The inputs the Student may choose. Without a grant, browsers list inputs
 * without ids, or not at all; those cannot be requested, so the browser
 * default stands for them.
 */
export function listRehearsalMicrophonePreviewInputs(
	devices: Iterable<RehearsalMicrophonePreviewDeviceInfo>,
): RehearsalMicrophonePreviewInput[] {
	const inputs: RehearsalMicrophonePreviewInput[] = [];
	const listedDeviceIds = new Set<string>();
	for (const { kind, deviceId, label } of devices) {
		if (
			kind !== "audioinput" ||
			!deviceId ||
			listedDeviceIds.has(deviceId)
		) {
			continue;
		}
		listedDeviceIds.add(deviceId);
		inputs.push({ deviceId, label });
	}
	return inputs;
}

export const REHEARSAL_MICROPHONE_PREVIEW_CHOICE_KIND = {
	/** Lets the browser pick the device; offered even while one is chosen. */
	BROWSER_DEFAULT: "browser-default",
	/** An input the browser currently lists. */
	LISTED_INPUT: "listed-input",
	/** The chosen device while the browser does not list it, so the request stays visible. */
	UNLISTED_REQUEST: "unlisted-request",
} as const;

export type RehearsalMicrophonePreviewChoiceKind =
	(typeof REHEARSAL_MICROPHONE_PREVIEW_CHOICE_KIND)[keyof typeof REHEARSAL_MICROPHONE_PREVIEW_CHOICE_KIND];

/** The choice value that requests the browser default. */
export const REHEARSAL_MICROPHONE_PREVIEW_BROWSER_DEFAULT_VALUE = "";

export interface RehearsalMicrophonePreviewChoice {
	readonly kind: RehearsalMicrophonePreviewChoiceKind;
	/** The device id, or the browser default value. */
	readonly value: string;
	/** The browser's label; empty when unknown or withheld. */
	readonly label: string;
}

export interface RehearsalMicrophonePreviewSelection {
	/** The browser default first, then every listed input. */
	readonly choices: readonly RehearsalMicrophonePreviewChoice[];
	/** The Student's request, which may differ from the device captured. */
	readonly requestedValue: string;
	/** The listed input a live track captures when the request does not name it. */
	readonly capturedInput: RehearsalMicrophonePreviewInput | null;
}

/**
 * Separates what the Student asked for from what the browser opened. A
 * default request may capture any input, and a chosen device may vanish from
 * the list; neither changes the request shown.
 */
export function resolveRehearsalMicrophonePreviewSelection({
	inputs,
	requestedDeviceId,
	capturedDeviceId,
}: {
	inputs: readonly RehearsalMicrophonePreviewInput[];
	requestedDeviceId: string | null;
	capturedDeviceId: string | null;
}): RehearsalMicrophonePreviewSelection {
	const choices: RehearsalMicrophonePreviewChoice[] = [
		{
			kind: REHEARSAL_MICROPHONE_PREVIEW_CHOICE_KIND.BROWSER_DEFAULT,
			value: REHEARSAL_MICROPHONE_PREVIEW_BROWSER_DEFAULT_VALUE,
			label: "",
		},
		...inputs.map((input) => ({
			kind: REHEARSAL_MICROPHONE_PREVIEW_CHOICE_KIND.LISTED_INPUT,
			value: input.deviceId,
			label: input.label,
		})),
	];
	if (
		requestedDeviceId &&
		!inputs.some((input) => input.deviceId === requestedDeviceId)
	) {
		choices.push({
			kind: REHEARSAL_MICROPHONE_PREVIEW_CHOICE_KIND.UNLISTED_REQUEST,
			value: requestedDeviceId,
			label: "",
		});
	}
	const capturedInput =
		capturedDeviceId && capturedDeviceId !== requestedDeviceId
			? (inputs.find((input) => input.deviceId === capturedDeviceId) ?? null)
			: null;
	return {
		choices,
		requestedValue:
			requestedDeviceId || REHEARSAL_MICROPHONE_PREVIEW_BROWSER_DEFAULT_VALUE,
		capturedInput,
	};
}

type RehearsalMicrophonePreviewTrackEvent = "mute" | "unmute" | "ended";

/** The part of a MediaStreamTrack the preview capture drives. */
export interface RehearsalMicrophonePreviewCaptureTrack
	extends RehearsalMicrophonePreviewTrack {
	getSettings(): { readonly deviceId?: string };
	stop(): void;
	addEventListener(
		type: RehearsalMicrophonePreviewTrackEvent,
		listener: () => void,
	): void;
	removeEventListener(
		type: RehearsalMicrophonePreviewTrackEvent,
		listener: () => void,
	): void;
}

export interface RehearsalMicrophonePreviewStream<Track> {
	getAudioTracks(): Track[];
	getTracks(): Array<{ stop(): void }>;
}

/** The part of MediaDevices the preview capture uses. */
export interface RehearsalMicrophonePreviewMediaDevices<Track> {
	getUserMedia(
		constraints: MediaStreamConstraints,
	): Promise<RehearsalMicrophonePreviewStream<Track>>;
	enumerateDevices(): Promise<readonly RehearsalMicrophonePreviewDeviceInfo[]>;
	addEventListener(type: "devicechange", listener: () => void): void;
	removeEventListener(type: "devicechange", listener: () => void): void;
}

export interface RehearsalMicrophonePreviewCaptureListeners<
	Track extends RehearsalMicrophonePreviewTrack,
> {
	/** The request is pending, holds a track, or failed. */
	onCaptureChange(capture: RehearsalMicrophonePreviewCapture<Track>): void;
	/** The track muted, unmuted or ended in place. */
	onTrackChange(): void;
	/** The newest list of inputs the browser permits. */
	onInputsChange(inputs: RehearsalMicrophonePreviewInput[]): void;
	/** The chosen device no longer exists; request the browser default instead. */
	onRequestedDeviceMissing(): void;
}

const REHEARSAL_MICROPHONE_PREVIEW_CONSTRAINTS: MediaTrackConstraints = {
	channelCount: 1,
	echoCancellation: true,
	noiseSuppression: true,
	autoGainControl: true,
};

/**
 * Opens the preview capture for one request and returns its release.
 *
 * It calls getUserMedia once. Every outcome, failures included, lists the
 * inputs the browser permits, so a busy device still leaves the Student other
 * choices without a second capture. Device changes and an ended track list
 * them again. Anything that completes after release is discarded: a late
 * stream is stopped, a late failure or listing is ignored, only the newest
 * listing publishes, and a failed listing keeps the previous one.
 */
export function openRehearsalMicrophonePreviewCapture<
	Track extends RehearsalMicrophonePreviewCaptureTrack,
>({
	media,
	requestKey,
	deviceId,
	onCaptureChange,
	onTrackChange,
	onInputsChange,
	onRequestedDeviceMissing,
}: {
	media: RehearsalMicrophonePreviewMediaDevices<Track> | undefined;
	requestKey: string;
	/** Null requests the browser default. */
	deviceId: string | null;
} & RehearsalMicrophonePreviewCaptureListeners<Track>): () => void {
	if (!media?.getUserMedia) {
		onCaptureChange({
			requestKey,
			track: null,
			failure: REHEARSAL_MICROPHONE_PREVIEW_STATUS.UNAVAILABLE,
		});
		return () => {};
	}
	const mediaDevices = media;
	let released = false;
	let ownedStream: RehearsalMicrophonePreviewStream<Track> | null = null;
	let observedTrack: Track | null = null;
	let listing = 0;

	function refreshInputs() {
		if (released) return;
		const version = ++listing;
		void Promise.resolve()
			.then(() => mediaDevices.enumerateDevices())
			.then(
				(devices) => {
					if (released || version !== listing) return;
					onInputsChange(listRehearsalMicrophonePreviewInputs(devices));
				},
				() => {
					/* Keep the last list; the browser default and retry remain. */
				},
			);
	}
	function followTrackState() {
		if (!released) onTrackChange();
	}
	function followTrackEnded() {
		if (released) return;
		onTrackChange();
		refreshInputs();
	}

	onCaptureChange({ requestKey, track: null, failure: null });
	mediaDevices.addEventListener("devicechange", refreshInputs);
	// Let a discarded StrictMode mount release before asking for permission.
	void Promise.resolve().then(async () => {
		if (released) return;
		let stream: RehearsalMicrophonePreviewStream<Track>;
		try {
			stream = await mediaDevices.getUserMedia({
				audio: deviceId
					? {
							...REHEARSAL_MICROPHONE_PREVIEW_CONSTRAINTS,
							deviceId: { exact: deviceId },
						}
					: REHEARSAL_MICROPHONE_PREVIEW_CONSTRAINTS,
			});
		} catch (error) {
			if (released) return;
			const errorName = error instanceof Error ? error.name : "";
			if (deviceId && isRehearsalMicrophonePreviewDeviceMissing(errorName)) {
				onRequestedDeviceMissing();
				return;
			}
			onCaptureChange({
				requestKey,
				track: null,
				failure: classifyRehearsalMicrophonePreviewFailure(errorName),
			});
			refreshInputs();
			return;
		}
		if (released) {
			for (const input of stream.getTracks()) input.stop();
			return;
		}
		ownedStream = stream;
		const track = stream.getAudioTracks()[0] ?? null;
		if (track) {
			observedTrack = track;
			track.addEventListener("mute", followTrackState);
			track.addEventListener("unmute", followTrackState);
			track.addEventListener("ended", followTrackEnded);
		}
		onCaptureChange({
			requestKey,
			track,
			failure: track ? null : REHEARSAL_MICROPHONE_PREVIEW_STATUS.UNAVAILABLE,
		});
		refreshInputs();
	});

	return () => {
		if (released) return;
		released = true;
		mediaDevices.removeEventListener("devicechange", refreshInputs);
		if (observedTrack) {
			observedTrack.removeEventListener("mute", followTrackState);
			observedTrack.removeEventListener("unmute", followTrackState);
			observedTrack.removeEventListener("ended", followTrackEnded);
		}
		for (const input of ownedStream?.getTracks() ?? []) input.stop();
	};
}
