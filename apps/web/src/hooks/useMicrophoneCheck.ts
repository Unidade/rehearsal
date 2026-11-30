import { useCallback, useEffect, useRef, useState } from "react";
import { useAudioStore } from "@/stores/audio-store";

export interface MicrophoneOption {
	deviceId: string;
	label: string;
}

export type MicrophoneCheckStatus =
	| "idle"
	| "requesting"
	| "ready"
	| "denied"
	| "unavailable";

export interface MicrophoneCheck {
	status: MicrophoneCheckStatus;
	devices: MicrophoneOption[];
	/** The device actually in use, as reported by the live track. */
	activeDeviceId: string | null;
	activeLabel: string | null;
	/** 0–1 RMS of the preview stream, for the level meter. */
	level: number;
	error: string | null;
	select: (deviceId: string | null) => void;
	/** Releases the preview capture; call before the rehearsal takes the device. */
	release: () => void;
}

const PREVIEW_CONSTRAINTS: MediaTrackConstraints = {
	channelCount: 1,
	echoCancellation: true,
	noiseSuppression: true,
	autoGainControl: true,
};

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
 * with `release()` before the Rehearsal claims it.
 */
export function useMicrophoneCheck(active: boolean): MicrophoneCheck {
	const preferredMicDeviceId = useAudioStore((s) => s.preferredMicDeviceId);
	const setPreferredMicDeviceId = useAudioStore(
		(s) => s.setPreferredMicDeviceId,
	);

	const [status, setStatus] = useState<MicrophoneCheckStatus>("idle");
	const [devices, setDevices] = useState<MicrophoneOption[]>([]);
	const [activeDeviceId, setActiveDeviceId] = useState<string | null>(null);
	const [activeLabel, setActiveLabel] = useState<string | null>(null);
	const [level, setLevel] = useState(0);
	const [error, setError] = useState<string | null>(null);

	const streamRef = useRef<MediaStream | null>(null);
	const contextRef = useRef<AudioContext | null>(null);
	const isReleasedRef = useRef(false);

	const stopPreview = useCallback(() => {
		for (const track of streamRef.current?.getTracks() ?? []) track.stop();
		streamRef.current = null;
		void contextRef.current?.close();
		contextRef.current = null;
		setLevel(0);
	}, []);

	const release = useCallback(() => {
		isReleasedRef.current = true;
		stopPreview();
		setStatus("idle");
	}, [stopPreview]);

	const refreshDevices = useCallback(async () => {
		const all = await navigator.mediaDevices.enumerateDevices();
		setDevices(
			all
				.filter((device) => device.kind === "audioinput")
				.map((device, index) => ({
					deviceId: device.deviceId,
					label: device.label || `Microfone ${index + 1}`,
				})),
		);
	}, []);

	// ── Preview capture ──
	// Re-runs on every device change, which is safe precisely because nothing
	// else holds the microphone during the check.
	useEffect(() => {
		if (!active || isReleasedRef.current) return;
		if (!navigator.mediaDevices?.getUserMedia) {
			setStatus("unavailable");
			return;
		}

		let cancelled = false;
		let frame = 0;
		setStatus("requesting");
		setError(null);

		void (async () => {
			try {
				const stream = await navigator.mediaDevices.getUserMedia({
					audio: preferredMicDeviceId
						? {
								...PREVIEW_CONSTRAINTS,
								deviceId: { exact: preferredMicDeviceId },
							}
						: PREVIEW_CONSTRAINTS,
				});
				if (cancelled) {
					for (const track of stream.getTracks()) track.stop();
					return;
				}

				stopPreview();
				streamRef.current = stream;

				// The browser is the authority on which device it actually opened —
				// read it back instead of assuming the request was honoured.
				const track = stream.getAudioTracks()[0] ?? null;
				const settings = track?.getSettings();
				setActiveDeviceId(settings?.deviceId ?? null);
				setActiveLabel(track?.label ?? null);

				// Labels are only populated once a grant exists, so the list is worth
				// re-reading now even if it was read before.
				await refreshDevices();

				const context = new AudioContext();
				contextRef.current = context;
				const source = context.createMediaStreamSource(stream);
				const analyser = context.createAnalyser();
				analyser.fftSize = 1024;
				analyser.smoothingTimeConstant = 0.5;
				source.connect(analyser);
				const samples = new Float32Array(analyser.fftSize);

				const tick = () => {
					analyser.getFloatTimeDomainData(samples);
					let sum = 0;
					for (const sample of samples) sum += sample * sample;
					setLevel(Math.sqrt(sum / samples.length));
					frame = requestAnimationFrame(tick);
				};
				frame = requestAnimationFrame(tick);

				setStatus("ready");
			} catch (err) {
				if (cancelled) return;
				const isDenied =
					err instanceof DOMException &&
					(err.name === "NotAllowedError" || err.name === "SecurityError");
				const isMissingDevice =
					err instanceof DOMException &&
					(err.name === "OverconstrainedError" || err.name === "NotFoundError");

				if (isMissingDevice && preferredMicDeviceId) {
					// A stored id from a device that is no longer plugged in: drop the
					// preference and let the effect re-run against the default.
					console.warn("[Audio] Microfone salvo indisponível:", err);
					setPreferredMicDeviceId(null);
					return;
				}

				setStatus(isDenied ? "denied" : "unavailable");
				setError(
					isDenied
						? "Permita o acesso ao microfone na barra do navegador para continuar."
						: err instanceof Error
							? err.message
							: "Não foi possível acessar o microfone.",
				);
			}
		})();

		return () => {
			cancelled = true;
			cancelAnimationFrame(frame);
		};
	}, [
		active,
		preferredMicDeviceId,
		refreshDevices,
		setPreferredMicDeviceId,
		stopPreview,
	]);

	useEffect(() => {
		const mediaDevices = navigator.mediaDevices;
		if (!mediaDevices?.addEventListener) return;
		const handleChange = () => void refreshDevices();
		mediaDevices.addEventListener("devicechange", handleChange);
		return () => mediaDevices.removeEventListener("devicechange", handleChange);
	}, [refreshDevices]);

	useEffect(() => stopPreview, [stopPreview]);

	const select = useCallback(
		(deviceId: string | null) => {
			setPreferredMicDeviceId(deviceId);
		},
		[setPreferredMicDeviceId],
	);

	return {
		status,
		devices,
		activeDeviceId,
		activeLabel,
		level,
		error,
		select,
		release,
	};
}
