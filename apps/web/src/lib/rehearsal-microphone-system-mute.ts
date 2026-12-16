import type { RehearsalBootPhase } from "@/hooks/rehearsal-boot-machine";

/**
 * The slice of the published LiveKit `MediaStreamTrack` this module reads.
 * It only listens; the runtime keeps sole ownership of the track.
 */
export type RehearsalMicrophoneSystemMuteTrack = Pick<
	MediaStreamTrack,
	"muted" | "readyState"
> &
	Pick<EventTarget, "addEventListener" | "removeEventListener">;

/** pt-BR recovery hint shown while the system silences the published microphone. */
export const REHEARSAL_MICROPHONE_SYSTEM_MUTE_HINT =
	"O sistema silenciou seu microfone. Verifique o dispositivo ou outro app usando o microfone.";

const REHEARSAL_MICROPHONE_SYSTEM_MUTE_TRACK_EVENTS = [
	"mute",
	"unmute",
	"ended",
] as const;

/**
 * A `useSyncExternalStore` source bound to one track.
 *
 * Native `muted` means the browser or OS stopped delivering samples (a
 * hardware switch, another app taking the device, a phone call). It is
 * distinct from the Student's mute, which LiveKit applies through `enabled`.
 * An ended track is the runtime's microphone failure, not a system mute.
 *
 * Each track gets its own source, so a replaced track's late events reach an
 * unsubscribed listener and the snapshot always reads the current track.
 */
export interface RehearsalMicrophoneSystemMuteSource {
	subscribe: (onChange: () => void) => () => void;
	getSnapshot: () => boolean;
}

export function createRehearsalMicrophoneSystemMuteSource(
	track: RehearsalMicrophoneSystemMuteTrack | null,
): RehearsalMicrophoneSystemMuteSource {
	return {
		subscribe(onChange) {
			if (!track) return () => {};
			let isSubscribed = true;
			const notify = () => {
				if (isSubscribed) onChange();
			};
			for (const type of REHEARSAL_MICROPHONE_SYSTEM_MUTE_TRACK_EVENTS) {
				track.addEventListener(type, notify);
			}
			return () => {
				isSubscribed = false;
				for (const type of REHEARSAL_MICROPHONE_SYSTEM_MUTE_TRACK_EVENTS) {
					track.removeEventListener(type, notify);
				}
			};
		},
		getSnapshot() {
			return track !== null && track.readyState === "live" && track.muted;
		},
	};
}

/**
 * The hint belongs to a Live conversation only, and yields to the Student's
 * own mute: the button already says the microphone is off.
 */
export function isRehearsalMicrophoneSystemMuteHintVisible(input: {
	phase: RehearsalBootPhase;
	isUserMuted: boolean;
	isSystemMuted: boolean;
}): boolean {
	return input.phase === "live" && !input.isUserMuted && input.isSystemMuted;
}
