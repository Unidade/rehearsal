/* oxlint-disable anti-slop/no-unknown-parameters */

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test, vi } from "vitest";

import { StudentActiveTabCoordinator } from "./single-active-tab";
import {
	registerStudentActiveTabRuntimeRelease,
	releaseStudentActiveTabRuntime,
} from "./student-active-tab-runtime";

type StudentActiveTabLockCallback = (
	lock: { name: string; mode: "exclusive" } | null,
) => unknown;
type StudentActiveTabPendingLockRequest = {
	name: string;
	callback: StudentActiveTabLockCallback;
	resolve: (value: unknown) => void;
	reject: (error: unknown) => void;
	signal?: AbortSignal;
	onAbort?: () => void;
};

class StudentActiveTabTestLockManager {
	private readonly heldLockNames = new Map<
		string,
		StudentActiveTabPendingLockRequest
	>();
	private readonly requestQueues = new Map<
		string,
		StudentActiveTabPendingLockRequest[]
	>();

	request(
		name: string,
		options: { ifAvailable?: boolean; signal?: AbortSignal },
		callback: StudentActiveTabLockCallback,
	): Promise<unknown> {
		// Match Web Locks: ifAvailable and signal cannot be combined.
		if (options.ifAvailable && options.signal) {
			return Promise.reject(
				new DOMException("Invalid lock options", "NotSupportedError"),
			);
		}
		return new Promise((resolve, reject) => {
			const request = {
				name,
				callback,
				resolve,
				reject,
				signal: options.signal,
			};
			queueMicrotask(() =>
				this.enqueueOrGrantStudentActiveTabLock(request, options),
			);
		});
	}

	getStudentActiveTabHeldLockCount(): number {
		return this.heldLockNames.size;
	}

	crashStudentActiveTabOwner(): void {
		const names = [...this.heldLockNames.keys()];
		this.heldLockNames.clear();
		for (const name of names) this.processStudentActiveTabLockQueue(name);
	}

	private enqueueOrGrantStudentActiveTabLock(
		request: StudentActiveTabPendingLockRequest,
		options: { ifAvailable?: boolean; signal?: AbortSignal },
	): void {
		if (options.signal?.aborted) {
			request.reject(new DOMException("Aborted", "AbortError"));
			return;
		}
		if (options.ifAvailable) {
			if (
				this.heldLockNames.has(request.name) ||
				(this.requestQueues.get(request.name)?.length ?? 0) > 0
			) {
				Promise.resolve(request.callback(null)).then(
					request.resolve,
					request.reject,
				);
			} else {
				this.grantStudentActiveTabLock(request);
			}
			return;
		}

		const queue = this.requestQueues.get(request.name) ?? [];
		queue.push(request);
		this.requestQueues.set(request.name, queue);
		request.onAbort = () => {
			const currentQueue = this.requestQueues.get(request.name);
			const requestIndex = currentQueue?.indexOf(request) ?? -1;
			if (currentQueue && requestIndex >= 0)
				currentQueue.splice(requestIndex, 1);
			request.reject(new DOMException("Aborted", "AbortError"));
			this.processStudentActiveTabLockQueue(request.name);
		};
		options.signal?.addEventListener("abort", request.onAbort, { once: true });
		this.processStudentActiveTabLockQueue(request.name);
	}

	private processStudentActiveTabLockQueue(name: string): void {
		if (this.heldLockNames.has(name)) return;
		const request = this.requestQueues.get(name)?.shift();
		if (request) this.grantStudentActiveTabLock(request);
	}

	private grantStudentActiveTabLock(
		request: StudentActiveTabPendingLockRequest,
	): void {
		this.heldLockNames.set(request.name, request);
		if (request.onAbort)
			request.signal?.removeEventListener("abort", request.onAbort);
		Promise.resolve(request.callback({ name: request.name, mode: "exclusive" }))
			.then(request.resolve, request.reject)
			.finally(() => {
				if (this.heldLockNames.get(request.name) !== request) return;
				this.heldLockNames.delete(request.name);
				this.processStudentActiveTabLockQueue(request.name);
			});
	}
}

class StudentActiveTabTestBroadcastChannel extends EventTarget {
	private static readonly channels = new Map<
		string,
		Set<StudentActiveTabTestBroadcastChannel>
	>();

	constructor(private readonly channelName: string) {
		super();
		const peers =
			StudentActiveTabTestBroadcastChannel.channels.get(channelName) ??
			new Set();
		peers.add(this);
		StudentActiveTabTestBroadcastChannel.channels.set(channelName, peers);
	}

	postMessage(message: unknown): void {
		for (const peer of StudentActiveTabTestBroadcastChannel.channels.get(
			this.channelName,
		) ?? []) {
			if (peer !== this)
				queueMicrotask(() => {
					if (
						StudentActiveTabTestBroadcastChannel.channels
							.get(this.channelName)
							?.has(peer)
					) {
						peer.dispatchEvent(new MessageEvent("message", { data: message }));
					}
				});
		}
	}

	close(): void {
		StudentActiveTabTestBroadcastChannel.channels
			.get(this.channelName)
			?.delete(this);
	}

	static reset(): void {
		StudentActiveTabTestBroadcastChannel.channels.clear();
	}
}

class StudentActiveTabTestWindow extends EventTarget {
	BroadcastChannel = StudentActiveTabTestBroadcastChannel;
	setTimeout = globalThis.setTimeout.bind(globalThis);
	clearTimeout = globalThis.clearTimeout.bind(globalThis);
}

const originalWindow = globalThis.window;
const originalNavigator = globalThis.navigator;
const startedCoordinators: StudentActiveTabCoordinator[] = [];
let studentActiveTabTestLocks: StudentActiveTabTestLockManager;

function createStudentActiveTabTestCoordinator(
	name: string,
	releases: string[],
): StudentActiveTabCoordinator {
	const coordinator = new StudentActiveTabCoordinator((reason) =>
		releases.push(`${name}:${reason}`),
	);
	startedCoordinators.push(coordinator);
	return coordinator;
}

async function flushStudentActiveTabCoordination(): Promise<void> {
	for (let index = 0; index < 30; index += 1) await Promise.resolve();
}

beforeEach(() => {
	vi.useFakeTimers();
	StudentActiveTabTestBroadcastChannel.reset();
	Object.defineProperty(globalThis, "window", {
		configurable: true,
		value: new StudentActiveTabTestWindow(),
	});
	studentActiveTabTestLocks = new StudentActiveTabTestLockManager();
	Object.defineProperty(globalThis, "navigator", {
		configurable: true,
		value: { locks: studentActiveTabTestLocks },
	});
});

afterEach(async () => {
	for (const coordinator of startedCoordinators.splice(0)) {
		coordinator.stopStudentActiveTabCoordination();
	}
	await flushStudentActiveTabCoordination();
	StudentActiveTabTestBroadcastChannel.reset();
	vi.useRealTimers();
	Object.defineProperty(globalThis, "window", {
		configurable: true,
		value: originalWindow,
	});
	Object.defineProperty(globalThis, "navigator", {
		configurable: true,
		value: originalNavigator,
	});
});

describe("Student active-tab coordination", () => {
	test("elects one owner and transfers ownership only after runtime release", async () => {
		const releases: string[] = [];
		const first = createStudentActiveTabTestCoordinator("first", releases);
		const second = createStudentActiveTabTestCoordinator("second", releases);
		first.startStudentActiveTabCoordination();
		second.startStudentActiveTabCoordination();
		await flushStudentActiveTabCoordination();

		const owner =
			first.getStudentActiveTabSnapshot().status === "active" ? first : second;
		const blocked = owner === first ? second : first;
		assert.equal(blocked.getStudentActiveTabSnapshot().status, "blocked");
		assert.equal(await blocked.claimStudentActiveTab(), "acquired");
		await flushStudentActiveTabCoordination();
		assert.equal(blocked.getStudentActiveTabSnapshot().status, "active");
		assert.equal(owner.getStudentActiveTabSnapshot().status, "blocked");
		assert.ok(releases.some((entry) => entry.endsWith(":takeover")));
	});

	test("serializes simultaneous takeover requests without evicting the winner", async () => {
		const releases: string[] = [];
		const owner = createStudentActiveTabTestCoordinator("owner", releases);
		const firstClaimant = createStudentActiveTabTestCoordinator(
			"first",
			releases,
		);
		const secondClaimant = createStudentActiveTabTestCoordinator(
			"second",
			releases,
		);
		owner.startStudentActiveTabCoordination();
		await flushStudentActiveTabCoordination();
		firstClaimant.startStudentActiveTabCoordination();
		secondClaimant.startStudentActiveTabCoordination();
		await flushStudentActiveTabCoordination();

		const firstClaim = firstClaimant.claimStudentActiveTab();
		const secondClaim = secondClaimant.claimStudentActiveTab();
		await flushStudentActiveTabCoordination();
		assert.equal(await firstClaim, "acquired");
		await vi.advanceTimersByTimeAsync(8_000);
		assert.equal(await secondClaim, "timed-out");
		assert.equal(firstClaimant.getStudentActiveTabSnapshot().status, "active");
		assert.equal(
			secondClaimant.getStudentActiveTabSnapshot().status,
			"blocked",
		);
	});

	test("reacquires after React Strict Mode's stop-start replay", async () => {
		const coordinator = createStudentActiveTabTestCoordinator("strict", []);
		coordinator.startStudentActiveTabCoordination();
		await flushStudentActiveTabCoordination();
		assert.equal(coordinator.getStudentActiveTabSnapshot().status, "active");
		coordinator.stopStudentActiveTabCoordination();
		coordinator.startStudentActiveTabCoordination();
		await flushStudentActiveTabCoordination();
		assert.equal(coordinator.getStudentActiveTabSnapshot().status, "active");
	});
});

describe("Student active-tab release and recovery", () => {
	function holdUnresponsiveStudentTabLock(): StudentActiveTabTestLockManager {
		const locks = studentActiveTabTestLocks;
		void locks.request(
			"rehearsal:student-dashboard:single-active:v1",
			{},
			() => new Promise(() => {}),
		);
		return locks;
	}

	test("takeover disables reconnects and disconnects voice before activating the new runtime", async () => {
		const events: string[] = [];
		let reconnectAllowed = true;
		const unregister = registerStudentActiveTabRuntimeRelease(() => {
			reconnectAllowed = false;
			events.push("voice-disconnected");
		});
		const owner = new StudentActiveTabCoordinator(
			releaseStudentActiveTabRuntime,
		);
		startedCoordinators.push(owner);
		const claimant = createStudentActiveTabTestCoordinator("claimant", events);
		claimant.subscribeToStudentActiveTab(() => {
			if (claimant.getStudentActiveTabSnapshot().status === "active") {
				assert.equal(reconnectAllowed, false);
				events.push("new-runtime-active");
			}
		});
		try {
			owner.startStudentActiveTabCoordination();
			await flushStudentActiveTabCoordination();
			claimant.startStudentActiveTabCoordination();
			await flushStudentActiveTabCoordination();
			assert.equal(await claimant.claimStudentActiveTab(), "acquired");
			assert.deepEqual(events, ["voice-disconnected", "new-runtime-active"]);
		} finally {
			unregister();
		}
	});

	test("stopping a pending takeover cancels it without a later lock grant", async () => {
		const locks = holdUnresponsiveStudentTabLock();
		const claimant = createStudentActiveTabTestCoordinator("claimant", []);
		claimant.startStudentActiveTabCoordination();
		await flushStudentActiveTabCoordination();
		const claim = claimant.claimStudentActiveTab();
		await flushStudentActiveTabCoordination();
		claimant.stopStudentActiveTabCoordination();
		assert.equal(await claim, "cancelled");
		locks.crashStudentActiveTabOwner();
		await flushStudentActiveTabCoordination();
		assert.equal(locks.getStudentActiveTabHeldLockCount(), 0);
		assert.equal(claimant.getStudentActiveTabSnapshot().status, "stopped");
	});

	test("pagehide cancels a pending claim and pageshow can acquire after owner death", async () => {
		const locks = holdUnresponsiveStudentTabLock();
		const claimant = createStudentActiveTabTestCoordinator("claimant", []);
		claimant.startStudentActiveTabCoordination();
		await flushStudentActiveTabCoordination();
		const claim = claimant.claimStudentActiveTab();
		await flushStudentActiveTabCoordination();
		window.dispatchEvent(new Event("pagehide"));
		assert.equal(await claim, "cancelled");
		locks.crashStudentActiveTabOwner();
		await flushStudentActiveTabCoordination();
		assert.equal(locks.getStudentActiveTabHeldLockCount(), 0);
		window.dispatchEvent(new Event("pageshow"));
		await flushStudentActiveTabCoordination();
		assert.equal(claimant.getStudentActiveTabSnapshot().status, "active");
	});

	test("pagehide releases the active runtime and pageshow reacquires", async () => {
		const releases: string[] = [];
		const coordinator = createStudentActiveTabTestCoordinator(
			"owner",
			releases,
		);
		coordinator.startStudentActiveTabCoordination();
		await flushStudentActiveTabCoordination();
		window.dispatchEvent(new Event("pagehide"));
		await flushStudentActiveTabCoordination();
		assert.deepEqual(releases, ["owner:pagehide"]);
		assert.equal(coordinator.getStudentActiveTabSnapshot().status, "blocked");
		window.dispatchEvent(new Event("pageshow"));
		await flushStudentActiveTabCoordination();
		assert.equal(coordinator.getStudentActiveTabSnapshot().status, "active");
	});

	test("a focused blocked tab recovers a crashed owner's browser-released lock", async () => {
		const locks = holdUnresponsiveStudentTabLock();
		const coordinator = createStudentActiveTabTestCoordinator("survivor", []);
		coordinator.startStudentActiveTabCoordination();
		await flushStudentActiveTabCoordination();
		assert.equal(coordinator.getStudentActiveTabSnapshot().status, "blocked");
		locks.crashStudentActiveTabOwner();
		window.dispatchEvent(new Event("focus"));
		await flushStudentActiveTabCoordination();
		assert.equal(coordinator.getStudentActiveTabSnapshot().status, "active");
	});

	test("a pending takeover acquires when an unresponsive owner crashes", async () => {
		const locks = holdUnresponsiveStudentTabLock();
		const coordinator = createStudentActiveTabTestCoordinator("survivor", []);
		coordinator.startStudentActiveTabCoordination();
		await flushStudentActiveTabCoordination();
		const claim = coordinator.claimStudentActiveTab();
		await flushStudentActiveTabCoordination();
		locks.crashStudentActiveTabOwner();
		assert.equal(await claim, "acquired");
		assert.equal(coordinator.getStudentActiveTabSnapshot().status, "active");
	});

	test("a timed-out takeover cannot acquire after the owner disappears", async () => {
		const locks = holdUnresponsiveStudentTabLock();
		const coordinator = createStudentActiveTabTestCoordinator("survivor", []);
		coordinator.startStudentActiveTabCoordination();
		await flushStudentActiveTabCoordination();
		const claim = coordinator.claimStudentActiveTab();
		await vi.advanceTimersByTimeAsync(8_000);
		assert.equal(await claim, "timed-out");
		locks.crashStudentActiveTabOwner();
		await flushStudentActiveTabCoordination();
		assert.equal(locks.getStudentActiveTabHeldLockCount(), 0);
		assert.equal(coordinator.getStudentActiveTabSnapshot().status, "blocked");
	});

	test.each(["locks", "channel"])(
		"missing %s support blocks the workspace without acquiring",
		async (missing) => {
			if (missing === "locks")
				Object.defineProperty(globalThis, "navigator", {
					configurable: true,
					value: {},
				});
			else
				Object.defineProperty(window, "BroadcastChannel", { value: undefined });
			const coordinator = createStudentActiveTabTestCoordinator(
				"unsupported",
				[],
			);
			coordinator.startStudentActiveTabCoordination();
			await flushStudentActiveTabCoordination();
			assert.equal(
				coordinator.getStudentActiveTabSnapshot().status,
				"unsupported",
			);
			assert.equal(await coordinator.claimStudentActiveTab(), "unsupported");
			window.dispatchEvent(new Event("pageshow"));
			window.dispatchEvent(new Event("focus"));
			assert.equal(
				coordinator.getStudentActiveTabSnapshot().status,
				"unsupported",
			);
		},
	);

	test("an insecure browser without crypto can still render the unsupported gate", () => {
		vi.stubGlobal("crypto", undefined);
		Object.defineProperty(globalThis, "navigator", {
			configurable: true,
			value: {},
		});
		try {
			const coordinator = createStudentActiveTabTestCoordinator("insecure", []);
			coordinator.startStudentActiveTabCoordination();
			assert.equal(
				coordinator.getStudentActiveTabSnapshot().status,
				"unsupported",
			);
		} finally {
			vi.unstubAllGlobals();
		}
	});

	test("a rejected browser lock request reports an error and can restart", async () => {
		const error = new DOMException("Storage access denied", "SecurityError");
		const report = vi.spyOn(console, "error").mockImplementation(() => {});
		Object.defineProperty(globalThis, "navigator", {
			configurable: true,
			value: { locks: { request: () => Promise.reject(error) } },
		});
		const coordinator = createStudentActiveTabTestCoordinator("denied", []);
		try {
			coordinator.startStudentActiveTabCoordination();
			await flushStudentActiveTabCoordination();
			assert.equal(coordinator.getStudentActiveTabSnapshot().status, "error");
			assert.equal(await coordinator.claimStudentActiveTab(), "error");
			coordinator.stopStudentActiveTabCoordination();
			Object.defineProperty(globalThis, "navigator", {
				configurable: true,
				value: { locks: new StudentActiveTabTestLockManager() },
			});
			coordinator.startStudentActiveTabCoordination();
			await flushStudentActiveTabCoordination();
			assert.equal(coordinator.getStudentActiveTabSnapshot().status, "active");
		} finally {
			report.mockRestore();
		}
	});

	test("a failed handoff cancels its queued lock instead of granting it later", async () => {
		const locks = holdUnresponsiveStudentTabLock();
		const coordinator = createStudentActiveTabTestCoordinator("claimant", []);
		coordinator.startStudentActiveTabCoordination();
		await flushStudentActiveTabCoordination();
		const post = vi
			.spyOn(StudentActiveTabTestBroadcastChannel.prototype, "postMessage")
			.mockImplementation(() => {
				throw new Error("channel unavailable");
			});
		const report = vi.spyOn(console, "error").mockImplementation(() => {});
		try {
			assert.equal(await coordinator.claimStudentActiveTab(), "error");
			locks.crashStudentActiveTabOwner();
			await flushStudentActiveTabCoordination();
			assert.equal(locks.getStudentActiveTabHeldLockCount(), 0);
			assert.equal(coordinator.getStudentActiveTabSnapshot().status, "error");
		} finally {
			post.mockRestore();
			report.mockRestore();
		}
	});

	test("a cleanup failure cannot leave the previous runtime holding the lock", async () => {
		const report = vi.spyOn(console, "error").mockImplementation(() => {});
		const owner = new StudentActiveTabCoordinator(() => {
			throw new Error("cleanup failed");
		});
		startedCoordinators.push(owner);
		const claimant = createStudentActiveTabTestCoordinator("claimant", []);
		try {
			owner.startStudentActiveTabCoordination();
			await flushStudentActiveTabCoordination();
			claimant.startStudentActiveTabCoordination();
			await flushStudentActiveTabCoordination();
			assert.equal(await claimant.claimStudentActiveTab(), "acquired");
			assert.equal(owner.getStudentActiveTabSnapshot().status, "blocked");
		} finally {
			report.mockRestore();
		}
	});

	test("runtime cleanup attempts every registration even when one fails", () => {
		const events: string[] = [];
		const unregisterFailure = registerStudentActiveTabRuntimeRelease(() => {
			throw new Error("cleanup failed");
		});
		const unregisterVoice = registerStudentActiveTabRuntimeRelease(() =>
			events.push("voice-disconnected"),
		);
		try {
			assert.throws(releaseStudentActiveTabRuntime, AggregateError);
			assert.deepEqual(events, ["voice-disconnected"]);
			unregisterFailure();
			unregisterVoice();
			releaseStudentActiveTabRuntime();
			assert.deepEqual(events, ["voice-disconnected"]);
		} finally {
			unregisterFailure();
			unregisterVoice();
		}
	});
});
