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
	| typeof REHEARSAL_MICROPHONE_PREVIEW_STATUS.UNAVAILABLE;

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
	return name === "NotAllowedError" || name === "SecurityError"
		? REHEARSAL_MICROPHONE_PREVIEW_STATUS.DENIED
		: REHEARSAL_MICROPHONE_PREVIEW_STATUS.UNAVAILABLE;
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
