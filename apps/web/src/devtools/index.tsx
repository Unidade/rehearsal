import { useEffect } from "react";
import { useAudioStore } from "@/stores/audio-store";
import { registerRehearsalDevtoolsControls } from "./rehearsal-controls";
import { countRehearsalRenderProbeEvent } from "./render-probe";

type RehearsalDevtoolsMountProps = {
	onEngineOfflineChange: (offline: boolean) => void;
};

/**
 * Registers route-owned commands for the global TanStack Devtools plugin.
 * This bridge renders nothing and owns no audio, VAD, or scene resources.
 */
function DevelopmentRehearsalDevtoolsMount({
	onEngineOfflineChange,
}: RehearsalDevtoolsMountProps) {
	useEffect(() => {
		return registerRehearsalDevtoolsControls({
			setEngineOffline: onEngineOfflineChange,
		});
	}, [onEngineOfflineChange]);

	// Every live connection status change is counted, so a measurement can
	// prove that a layout change never reconnects the room.
	useEffect(
		() =>
			useAudioStore.subscribe((state, previous) => {
				const status = state.liveAgentConnection.status;
				if (status !== previous.liveAgentConnection.status) {
					countRehearsalRenderProbeEvent(`live-connection:${status}`);
				}
			}),
		[],
	);

	return null;
}

// Production builds fold `import.meta.env.DEV` to false, so the controls
// registry is tree-shaken along with the bridge.
export const RehearsalDevtoolsMount: (
	props: RehearsalDevtoolsMountProps,
) => null = import.meta.env.DEV
	? DevelopmentRehearsalDevtoolsMount
	: () => null;
