/**
 * Coalesces snapshot refresh requests from SSE invalidations, reconnects, and
 * tab visibility. At most one refresh runs at a time; any number of requests
 * that arrive while it runs collapse into exactly one follow-up refresh, which
 * also runs when the in-flight refresh fails, so a burst or a failure never
 * swallows the latest invalidation. A failed refresh is reported and not
 * retried on its own: the next invalidation, reconnect, or visibility change
 * requests another.
 */
export function createRehearsalSnapshotRefreshCoalescer(options: {
	refreshSnapshot: () => Promise<void>;
	reportRefreshFailure: (error: Error) => void;
}) {
	let refreshInFlight = false;
	let refreshRequested = false;
	let stopped = false;

	const drainRefreshRequests = async () => {
		refreshInFlight = true;
		try {
			while (refreshRequested && !stopped) {
				refreshRequested = false;
				try {
					await options.refreshSnapshot();
				} catch (error) {
					options.reportRefreshFailure(
						error instanceof Error
							? error
							: new Error("snapshot refresh failed", { cause: error }),
					);
				}
			}
		} finally {
			refreshInFlight = false;
		}
	};

	return {
		requestRefresh() {
			if (stopped) return;
			refreshRequested = true;
			if (!refreshInFlight) void drainRefreshRequests();
		},
		/** Stops after the refresh in flight, if any; later requests are ignored. */
		stop() {
			stopped = true;
		},
	};
}
