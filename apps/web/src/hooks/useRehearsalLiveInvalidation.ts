import { useRouter } from "@tanstack/react-router";
import { useEffect } from "react";
import { getRehearsalLiveEventsPath } from "@/api/rehearsals";
import { createRehearsalSnapshotRefreshCoalescer } from "@/lib/rehearsal-snapshot-refresh";

/**
 * SSE carries invalidations, never domain state. Each notification, each
 * reconnect, and each return to a hidden tab reloads the cohesive workspace
 * snapshot — and with it the server clock — used by the page. A tab that slept
 * through a deadline must not keep rendering the clock it fell asleep with.
 */
export function useRehearsalLiveInvalidation(rehearsalId: string) {
	const router = useRouter();

	useEffect(() => {
		// Same origin, so the session cookie authenticates the stream directly.
		const events = new EventSource(getRehearsalLiveEventsPath(rehearsalId));
		const snapshotRefresh = createRehearsalSnapshotRefreshCoalescer({
			refreshSnapshot: () => router.invalidate(),
			reportRefreshFailure: (error) => {
				console.error(
					"[Rehearsal live invalidation] Snapshot refresh failed",
					error,
				);
			},
		});
		const refresh = () => snapshotRefresh.requestRefresh();

		const refreshWhenVisible = () => {
			if (document.visibilityState === "visible") refresh();
		};

		events.addEventListener("rehearsal-invalidation", refresh);
		events.addEventListener("rehearsal-reconnected", refresh);
		document.addEventListener("visibilitychange", refreshWhenVisible);
		return () => {
			snapshotRefresh.stop();
			events.close();
			document.removeEventListener("visibilitychange", refreshWhenVisible);
		};
	}, [rehearsalId, router]);
}
