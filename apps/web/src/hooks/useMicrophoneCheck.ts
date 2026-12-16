import { useCallback, useEffect, useState } from "react";
import {
	classifyRehearsalMicrophonePreviewFailure,
	createRehearsalMicrophonePreviewRequestKey,
	isRehearsalMicrophonePreviewDeviceMissing,
	REHEARSAL_MICROPHONE_PREVIEW_STATUS,
	type RehearsalMicrophonePreviewCapture,
	type RehearsalMicrophonePreviewStatus,
	resolveRehearsalMicrophonePreviewStatus,
} from "@/lib/rehearsal-microphone-preview";
import { useAudioStore } from "@/stores/audio-store";

export interface MicrophoneOption {
	deviceId: string;
	label: string;
}

export interface MicrophoneCheck {
	status: RehearsalMicrophonePreviewStatus;
	devices: MicrophoneOption[];
	/** The device in use, or the one being requested. */
	activeDeviceId: string | null;
	/** Present while the requested device is open; it may still be muted. */
	track: MediaStreamTrack | null;
	/** Choosing the device already requested reopens it. */
	select: (deviceId: string | null) => void;
	/** Reopens the requested device, for example after permission is restored. */
	retry: () => void;
}

const PREVIEW_CONSTRAINTS: MediaTrackConstraints = {
	channelCount: 1,
	echoCancellation: true,
	noiseSuppression: true,
	autoGainControl: true,
};

const PREVIEW_TRACK_EVENTS = ["mute", "unmute", "ended"] as const;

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
 * when deactivated before the Rehearsal claims it.
 */
export function useMicrophoneCheck(active: boolean): MicrophoneCheck {
	const preferredMicDeviceId = useAudioStore((s) => s.preferredMicDeviceId);
	const setPreferredMicDeviceId = useAudioStore(
		(s) => s.setPreferredMicDeviceId,
	);

	const [attempt, setAttempt] = useState(0);
	const [devices, setDevices] = useState<MicrophoneOption[]>([]);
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
		const media = navigator.mediaDevices;
		if (!media?.getUserMedia) {
			setCapture({
				requestKey,
				track: null,
				failure: REHEARSAL_MICROPHONE_PREVIEW_STATUS.UNAVAILABLE,
			});
			return;
		}
		let cancelled = false;
		let owned: MediaStream | null = null;
		let enumeration = 0;
		function refreshDevices() {
			const version = ++enumeration;
			void media
				.enumerateDevices()
				.then((devices) => {
					if (cancelled || version !== enumeration) return;
					setDevices(
						devices
							.filter((d) => d.kind === "audioinput")
							.map((d, i) => ({
								deviceId: d.deviceId,
								label: d.label || `Microfone ${i + 1}`,
							})),
					);
				})
				.catch(() => {
					/* A working input remains usable without labels. */
				});
		}
		function observeTrack(event: Event) {
			if (cancelled) return;
			setTrackRevision((revision) => revision + 1);
			if (event.type === "ended") refreshDevices();
		}
		setCapture({ requestKey, track: null, failure: null });
		media.addEventListener("devicechange", refreshDevices);
		// Let a discarded StrictMode mount cancel before asking for permission.
		void Promise.resolve().then(async () => {
			if (cancelled) return;
			try {
				const stream = await media.getUserMedia({
					audio: preferredMicDeviceId
						? {
								...PREVIEW_CONSTRAINTS,
								deviceId: { exact: preferredMicDeviceId },
							}
						: PREVIEW_CONSTRAINTS,
				});
				if (cancelled) {
					for (const input of stream.getTracks()) input.stop();
					return;
				}
				owned = stream;
				const input = stream.getAudioTracks()[0];
				for (const type of PREVIEW_TRACK_EVENTS) {
					input?.addEventListener(type, observeTrack);
				}
				setCapture({
					requestKey,
					track: input ?? null,
					failure: input
						? null
						: REHEARSAL_MICROPHONE_PREVIEW_STATUS.UNAVAILABLE,
				});
				refreshDevices();
			} catch (error) {
				const errorName = error instanceof DOMException ? error.name : "";
				if (cancelled) return;
				if (
					preferredMicDeviceId &&
					isRehearsalMicrophonePreviewDeviceMissing(errorName)
				) {
					setPreferredMicDeviceId(null);
					return;
				}
				setCapture({
					requestKey,
					track: null,
					failure: classifyRehearsalMicrophonePreviewFailure(errorName),
				});
			}
		});
		return () => {
			cancelled = true;
			media.removeEventListener("devicechange", refreshDevices);
			for (const input of owned?.getTracks() ?? []) {
				for (const type of PREVIEW_TRACK_EVENTS) {
					input.removeEventListener(type, observeTrack);
				}
				input.stop();
			}
		};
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
		devices,
		activeDeviceId:
			currentTrack?.getSettings().deviceId ?? preferredMicDeviceId,
		track: currentTrack,
		select,
		retry,
	};
}
