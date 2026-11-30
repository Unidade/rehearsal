import { describe, expect, it } from "vitest";
import { createRehearsalSnapshotRefreshCoalescer } from "./rehearsal-snapshot-refresh";

function createControlledSnapshotRefresh() {
	const pendingRefreshes: Array<{
		resolve: () => void;
		reject: (error: Error) => void;
	}> = [];
	const failures: Error[] = [];
	const coalescer = createRehearsalSnapshotRefreshCoalescer({
		refreshSnapshot: () =>
			new Promise<void>((resolve, reject) => {
				pendingRefreshes.push({ resolve, reject });
			}),
		reportRefreshFailure: (error) => failures.push(error),
	});
	return { coalescer, pendingRefreshes, failures };
}

const settleMicrotasks = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("Rehearsal snapshot refresh coalescing", () => {
	it("collapses a burst during a refresh into exactly one follow-up", async () => {
		const { coalescer, pendingRefreshes } = createControlledSnapshotRefresh();

		coalescer.requestRefresh();
		for (let index = 0; index < 10; index += 1) coalescer.requestRefresh();
		expect(pendingRefreshes).toHaveLength(1);

		pendingRefreshes[0]?.resolve();
		await settleMicrotasks();
		expect(pendingRefreshes).toHaveLength(2);

		pendingRefreshes[1]?.resolve();
		await settleMicrotasks();
		expect(pendingRefreshes).toHaveLength(2);
	});

	it("still runs the follow-up when the refresh in flight fails", async () => {
		const { coalescer, pendingRefreshes, failures } =
			createControlledSnapshotRefresh();

		coalescer.requestRefresh();
		coalescer.requestRefresh();
		pendingRefreshes[0]?.reject(new Error("network down"));
		await settleMicrotasks();

		expect(failures).toHaveLength(1);
		expect(pendingRefreshes).toHaveLength(2);
	});

	it("does not retry a failed refresh on its own but accepts the next request", async () => {
		const { coalescer, pendingRefreshes, failures } =
			createControlledSnapshotRefresh();

		coalescer.requestRefresh();
		pendingRefreshes[0]?.reject(new Error("network down"));
		await settleMicrotasks();
		expect(failures).toHaveLength(1);
		expect(pendingRefreshes).toHaveLength(1);

		coalescer.requestRefresh();
		expect(pendingRefreshes).toHaveLength(2);
	});

	it("runs nothing after it is stopped", async () => {
		const { coalescer, pendingRefreshes } = createControlledSnapshotRefresh();

		coalescer.requestRefresh();
		coalescer.requestRefresh();
		coalescer.stop();
		pendingRefreshes[0]?.resolve();
		await settleMicrotasks();
		coalescer.requestRefresh();

		expect(pendingRefreshes).toHaveLength(1);
	});
});
