import { Profiler, type ProfilerOnRenderCallback, type ReactNode } from "react";

/**
 * A development-only render probe for the Rehearsal workspace.
 *
 * Each probed subtree reports its React commits (phase and duration) to
 * `window.__rehearsalRenderProbe`, so a live room can be measured from the
 * console: how many commits one keystroke or one view switch costs, and
 * whether a subtree that must stay mounted (the avatar stage) ever mounts
 * again. Production builds render the children directly.
 */

type RehearsalRenderProbeEntry = {
	mounts: number;
	updates: number;
	actualDurationMs: number;
	maxActualDurationMs: number;
};

type RehearsalRenderProbeRegistry = {
	entries: Record<string, RehearsalRenderProbeEntry>;
	counters: Record<string, number>;
	reset: () => void;
	summary: () => Record<string, RehearsalRenderProbeEntry | number>;
};

declare global {
	interface Window {
		__rehearsalRenderProbe?: RehearsalRenderProbeRegistry;
	}
}

function readRehearsalRenderProbeRegistry(): RehearsalRenderProbeRegistry {
	if (window.__rehearsalRenderProbe) return window.__rehearsalRenderProbe;
	const registry: RehearsalRenderProbeRegistry = {
		entries: {},
		counters: {},
		reset() {
			registry.entries = {};
			registry.counters = {};
		},
		summary() {
			const rounded: Record<string, RehearsalRenderProbeEntry | number> = {};
			for (const [id, entry] of Object.entries(registry.entries)) {
				rounded[id] = {
					...entry,
					actualDurationMs: Math.round(entry.actualDurationMs * 100) / 100,
					maxActualDurationMs:
						Math.round(entry.maxActualDurationMs * 100) / 100,
				};
			}
			for (const [name, count] of Object.entries(registry.counters)) {
				rounded[`counter:${name}`] = count;
			}
			return rounded;
		},
	};
	window.__rehearsalRenderProbe = registry;
	return registry;
}

const recordRehearsalRenderProbeCommit: ProfilerOnRenderCallback = (
	id,
	phase,
	actualDuration,
) => {
	const registry = readRehearsalRenderProbeRegistry();
	const entry = registry.entries[id] ?? {
		mounts: 0,
		updates: 0,
		actualDurationMs: 0,
		maxActualDurationMs: 0,
	};
	registry.entries[id] = entry;
	if (phase === "mount") entry.mounts += 1;
	else entry.updates += 1;
	entry.actualDurationMs += actualDuration;
	entry.maxActualDurationMs = Math.max(
		entry.maxActualDurationMs,
		actualDuration,
	);
};

/** Counts a named development event, such as a live connection attempt. */
export function countRehearsalRenderProbeEvent(name: string) {
	if (!import.meta.env.DEV) return;
	const registry = readRehearsalRenderProbeRegistry();
	registry.counters[name] = (registry.counters[name] ?? 0) + 1;
}

function DevelopmentRehearsalRenderProbe({
	id,
	children,
}: {
	id: string;
	children: ReactNode;
}) {
	return (
		<Profiler id={id} onRender={recordRehearsalRenderProbeCommit}>
			{children}
		</Profiler>
	);
}

function ProductionRehearsalRenderProbe({
	children,
}: {
	id: string;
	children: ReactNode;
}) {
	return children;
}

export const RehearsalRenderProbe = import.meta.env.DEV
	? DevelopmentRehearsalRenderProbe
	: ProductionRehearsalRenderProbe;
