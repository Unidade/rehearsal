import { useEffect } from "react";
import { registerRehearsalDevtoolsControls } from "./rehearsal-controls";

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

	return null;
}

// Production builds fold `import.meta.env.DEV` to false, so the controls
// registry is tree-shaken along with the bridge.
export const RehearsalDevtoolsMount: (
	props: RehearsalDevtoolsMountProps,
) => null = import.meta.env.DEV
	? DevelopmentRehearsalDevtoolsMount
	: () => null;
