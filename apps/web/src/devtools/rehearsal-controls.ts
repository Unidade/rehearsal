import { useSyncExternalStore } from "react";

type RehearsalDevtoolsControls = {
	setEngineOffline: (offline: boolean) => void;
};

let controls: RehearsalDevtoolsControls | null = null;
const listeners = new Set<() => void>();

function emitChange() {
	for (const listener of listeners) listener();
}

export function registerRehearsalDevtoolsControls(
	next: RehearsalDevtoolsControls,
): () => void {
	controls = next;
	emitChange();

	return () => {
		if (controls !== next) return;
		controls = null;
		emitChange();
	};
}

export function useRehearsalDevtoolsControls() {
	return useSyncExternalStore(
		(listener) => {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		() => controls,
		() => null,
	);
}
