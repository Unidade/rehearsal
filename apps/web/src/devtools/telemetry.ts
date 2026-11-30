/**
 * A one-way, development-only telemetry seam.
 *
 * The devtools panel reads almost everything it shows straight from the Zustand
 * stores, which keeps it a pure observer. The few things it needs that live in
 * component-local state — renderer counters sampled inside the Canvas — are
 * published through here instead of being lifted into application state or
 * threaded down as props: production code keeps exactly one `publishDevTelemetry`
 * call per fact, and nothing else in `src/` knows the panel exists.
 *
 * Every entry point is `import.meta.env.DEV`-guarded, so the calls fold away in
 * production builds along with the payloads they would have built.
 */

export interface DevTelemetryChannels {
	/** Standard renderer counters sampled without vendor debug extensions. */
	scene: {
		fps: number;
		calls: number;
		triangles: number;
		geometries: number;
		textures: number;
		renderer: string;
	};
}

export type DevTelemetryChannel = keyof DevTelemetryChannels;

type Listener = () => void;

const snapshots = new Map<DevTelemetryChannel, unknown>();
const listeners = new Map<DevTelemetryChannel, Set<Listener>>();

export function publishDevTelemetry<C extends DevTelemetryChannel>(
	channel: C,
	payload: DevTelemetryChannels[C],
): void {
	if (!import.meta.env.DEV) return;
	snapshots.set(channel, payload);
	for (const listener of listeners.get(channel) ?? []) listener();
}

export function readDevTelemetry<C extends DevTelemetryChannel>(
	channel: C,
): DevTelemetryChannels[C] | undefined {
	return snapshots.get(channel) as DevTelemetryChannels[C] | undefined;
}

export function subscribeDevTelemetry(
	channel: DevTelemetryChannel,
	listener: Listener,
): () => void {
	let channelListeners = listeners.get(channel);
	if (!channelListeners) {
		channelListeners = new Set();
		listeners.set(channel, channelListeners);
	}
	channelListeners.add(listener);
	return () => {
		channelListeners.delete(listener);
	};
}
