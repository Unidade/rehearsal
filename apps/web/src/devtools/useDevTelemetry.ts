import { useCallback, useSyncExternalStore } from "react";
import {
	type DevTelemetryChannel,
	type DevTelemetryChannels,
	readDevTelemetry,
	subscribeDevTelemetry,
} from "./telemetry";

/** Subscribes the panel to one telemetry channel. */
export function useDevTelemetry<C extends DevTelemetryChannel>(
	channel: C,
): DevTelemetryChannels[C] | undefined {
	const subscribe = useCallback(
		(listener: () => void) => subscribeDevTelemetry(channel, listener),
		[channel],
	);
	const getSnapshot = useCallback(() => readDevTelemetry(channel), [channel]);
	return useSyncExternalStore(subscribe, getSnapshot);
}
