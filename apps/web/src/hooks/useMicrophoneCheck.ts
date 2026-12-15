import { useCallback, useEffect, useState } from "react";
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
	track: MediaStreamTrack | null;
	error: string | null;
	select: (deviceId: string | null) => void;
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
 * when deactivated before the Rehearsal claims it.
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
	const [track, setTrack] = useState<MediaStreamTrack | null>(null);
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		if (!active) {
			setStatus("idle");
			return;
		}
		const media = navigator.mediaDevices;
		if (!media?.getUserMedia) {
			setStatus("unavailable");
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
		function ended() {
			if (cancelled) return;
			setTrack(null);
			setStatus("unavailable");
			setError(
				"Microfone desconectado. Verifique a permissão e selecione uma entrada.",
			);
			refreshDevices();
		}
		setStatus("requesting");
		setError(null);
		setTrack(null);
		setActiveDeviceId(null);
		setActiveLabel(null);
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
				if (!input || input.readyState === "ended") {
					ended();
					return;
				}
				input.addEventListener("ended", ended);
				setTrack(input);
				setActiveDeviceId(input.getSettings().deviceId ?? null);
				setActiveLabel(input.label);
				setStatus("ready");
				refreshDevices();
			} catch (err) {
				if (cancelled) return;
				const name = err instanceof DOMException ? err.name : "";
				if (
					preferredMicDeviceId &&
					(name === "OverconstrainedError" || name === "NotFoundError")
				) {
					setPreferredMicDeviceId(null);
					return;
				}
				const denied = name === "NotAllowedError" || name === "SecurityError";
				setStatus(denied ? "denied" : "unavailable");
				setError(
					denied
						? "Permita o acesso ao microfone na barra do navegador para continuar."
						: "Não foi possível acessar o microfone.",
				);
			}
		});
		return () => {
			cancelled = true;
			media.removeEventListener("devicechange", refreshDevices);
			for (const input of owned?.getTracks() ?? []) {
				input.removeEventListener("ended", ended);
				input.stop();
			}
		};
	}, [active, preferredMicDeviceId, setPreferredMicDeviceId]);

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
		track: active ? track : null,
		error,
		select,
	};
}
