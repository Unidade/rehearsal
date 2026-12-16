import { useCallback, useEffect, useState } from "react";
import {
	createRehearsalMicrophonePreviewRequestKey,
	openRehearsalMicrophonePreviewCapture,
	type RehearsalMicrophonePreviewCapture,
	type RehearsalMicrophonePreviewInput,
	type RehearsalMicrophonePreviewStatus,
	resolveRehearsalMicrophonePreviewStatus,
} from "@/lib/rehearsal-microphone-preview";
import { useAudioStore } from "@/stores/audio-store";

export interface MicrophoneCheck {
	status: RehearsalMicrophonePreviewStatus;
	/** Inputs the browser lets the Student request, listed after every outcome. */
	inputs: readonly RehearsalMicrophonePreviewInput[];
	/** The Student's choice; null requests the browser default. */
	requestedDeviceId: string | null;
	/** The device the live track reports; a default request may open any input. */
	capturedDeviceId: string | null;
	/** Present while the requested device is open; it may still be muted. */
	track: MediaStreamTrack | null;
	/** Choosing the device already requested reopens it. */
	select: (deviceId: string | null) => void;
	/** Reopens the requested device, for example after permission is restored. */
	retry: () => void;
}

/**
 * The pre-rehearsal microphone check, in the shape every meeting app uses: ask
 * for the device once, up front, and let the browser do the work.
 *
 * Asking before the Rehearsal starts is what makes the rest simple. The
 * permission prompt, the device labels (which browsers withhold until a grant),
 * the level preview and the choice itself all happen while nothing is live, so
 * the rehearsal hook only ever acquires a device the Student has already
 * confirmed — no switching a running capture, no tearing down a VAD mid-call.
 *
 * The preview owns exactly one MediaStream at a time and hands the device back
 * when deactivated before the Rehearsal claims it. A failed capture still lists
 * the permitted inputs, so a busy device never leaves the Student without
 * another choice.
 */
export function useMicrophoneCheck(active: boolean): MicrophoneCheck {
	const preferredMicDeviceId = useAudioStore((s) => s.preferredMicDeviceId);
	const setPreferredMicDeviceId = useAudioStore(
		(s) => s.setPreferredMicDeviceId,
	);

	const [attempt, setAttempt] = useState(0);
	const [inputs, setInputs] =
		useState<readonly RehearsalMicrophonePreviewInput[]>([]);
	const [capture, setCapture] =
		useState<RehearsalMicrophonePreviewCapture<MediaStreamTrack> | null>(null);
	// Mute, unmute and ended change the track in place; this re-reads it.
	const [, setTrackRevision] = useState(0);
	const requestKey = active
		? createRehearsalMicrophonePreviewRequestKey(preferredMicDeviceId, attempt)
		: null;

	useEffect(() => {
		if (requestKey === null) {
			setCapture(null);
			return;
		}
		return openRehearsalMicrophonePreviewCapture<MediaStreamTrack>({
			media: navigator.mediaDevices,
			requestKey,
			deviceId: preferredMicDeviceId,
			onCaptureChange: setCapture,
			onTrackChange: () => setTrackRevision((revision) => revision + 1),
			onInputsChange: setInputs,
			onRequestedDeviceMissing: () => setPreferredMicDeviceId(null),
		});
	}, [requestKey, preferredMicDeviceId, setPreferredMicDeviceId]);

	const retry = useCallback(() => {
		setAttempt((current) => current + 1);
	}, []);

	const select = useCallback(
		(deviceId: string | null) => {
			if (deviceId === useAudioStore.getState().preferredMicDeviceId) {
				retry();
			} else {
				setPreferredMicDeviceId(deviceId);
			}
		},
		[retry, setPreferredMicDeviceId],
	);

	const status = resolveRehearsalMicrophonePreviewStatus(requestKey, capture);
	const currentTrack =
		capture !== null &&
		capture.requestKey === requestKey &&
		capture.track?.readyState === "live"
			? capture.track
			: null;

	return {
		status,
		inputs,
		requestedDeviceId: preferredMicDeviceId,
		capturedDeviceId: currentTrack?.getSettings().deviceId || null,
		track: currentTrack,
		select,
		retry,
	};
}
