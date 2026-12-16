import { useMemo, useSyncExternalStore } from "react";
import {
	createRehearsalMicrophoneSystemMuteSource,
	type RehearsalMicrophoneSystemMuteTrack,
} from "@/lib/rehearsal-microphone-system-mute";

/**
 * Whether the system has silenced the published microphone track. A new
 * track (LiveKit restart) or `null` (teardown) swaps the source, so React
 * drops the previous track's listeners before reading the next one.
 */
export function useRehearsalMicrophoneSystemMute(
	track: RehearsalMicrophoneSystemMuteTrack | null,
): boolean {
	const source = useMemo(
		() => createRehearsalMicrophoneSystemMuteSource(track),
		[track],
	);
	return useSyncExternalStore(
		source.subscribe,
		source.getSnapshot,
		source.getSnapshot,
	);
}
