/* oxlint-disable anti-slop/no-unknown-parameters, anti-slop/no-runtime-typeof, anti-slop/no-unsafe-dictionary-type */

export type StudentActiveTabCoordinationStatus =
	| "stopped"
	| "starting"
	| "active"
	| "blocked"
	| "claiming"
	| "unsupported"
	| "error";

export type StudentActiveTabReleaseReason = "takeover" | "pagehide" | "stop";

export interface StudentActiveTabCoordinationSnapshot {
	readonly status: StudentActiveTabCoordinationStatus;
	readonly error?: unknown;
}

export type StudentActiveTabGateView =
	| { readonly type: "content" }
	| { readonly type: "loading" }
	| { readonly type: "blocked"; readonly claimInProgress: boolean }
	| { readonly type: "unsupported" }
	| { readonly type: "error"; readonly error: unknown };

export type StudentActiveTabClaimResult =
	| "acquired"
	| "already-active"
	| "timed-out"
	| "cancelled"
	| "unsupported"
	| "error";

export type ReleaseStudentActiveTabRuntime = (
	reason: StudentActiveTabReleaseReason,
) => void;

const STUDENT_ACTIVE_TAB_LOCK_NAME =
	"rehearsal:student-dashboard:single-active:v1";
const STUDENT_ACTIVE_TAB_CHANNEL_NAME = `${STUDENT_ACTIVE_TAB_LOCK_NAME}:coordination:v1`;
const STUDENT_ACTIVE_TAB_CLAIM_TIMEOUT_MS = 8_000;

type StudentActiveTabHandoffMessage =
	| {
			readonly protocol: "single-active-tab/v1";
			readonly type: "owner-query";
			readonly requesterId: string;
			readonly requestId: string;
	  }
	| {
			readonly protocol: "single-active-tab/v1";
			readonly type: "owner-announcement";
			readonly ownerId: string;
			readonly leaseId: string;
	  }
	| {
			readonly protocol: "single-active-tab/v1";
			readonly type: "takeover-request";
			readonly requesterId: string;
			readonly requestId: string;
			readonly targetLeaseId: string;
	  };

type StudentActiveTabLockClaim = {
	readonly controller: AbortController;
	readonly result: Promise<StudentActiveTabClaimResult>;
	readonly settle: (result: StudentActiveTabClaimResult) => void;
	readonly requestId: string;
	release?: () => void;
	timeoutId?: number;
	targetLeaseId?: string;
};

function createStudentActiveTabCoordinationId(): string {
	// Correlation only: unsupported/insecure browsers still need to render the gate.
	return (
		globalThis.crypto?.randomUUID?.() ??
		`${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
	);
}

function isStudentActiveTabHandoffMessage(
	value: unknown,
): value is StudentActiveTabHandoffMessage {
	if (!value || typeof value !== "object") return false;
	const message = value as Record<string, unknown>;
	if (message.protocol !== "single-active-tab/v1") return false;
	switch (message.type) {
		case "owner-query":
			return (
				typeof message.requesterId === "string" &&
				typeof message.requestId === "string"
			);
		case "owner-announcement":
			return (
				typeof message.ownerId === "string" &&
				typeof message.leaseId === "string"
			);
		case "takeover-request":
			return (
				typeof message.requesterId === "string" &&
				typeof message.requestId === "string" &&
				typeof message.targetLeaseId === "string"
			);
		default:
			return false;
	}
}

/** Same-origin browser coordination only; Fastify owns Student permissions. */
export class StudentActiveTabCoordinator {
	private readonly instanceId = createStudentActiveTabCoordinationId();
	private readonly listeners = new Set<() => void>();
	private snapshot: StudentActiveTabCoordinationSnapshot = {
		status: "stopped",
	};
	private channel: BroadcastChannel | null = null;
	private started = false;
	private lockClaim: StudentActiveTabLockClaim | null = null;
	private lockTask: Promise<void> = Promise.resolve();
	private ownerLeaseId: string | null = null;
	private observedLeaseId: string | null = null;

	constructor(
		private readonly releaseStudentRuntime: ReleaseStudentActiveTabRuntime,
	) {}

	public getStudentActiveTabSnapshot =
		(): StudentActiveTabCoordinationSnapshot => this.snapshot;

	public subscribeToStudentActiveTab = (listener: () => void): (() => void) => {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	};

	public startStudentActiveTabCoordination(): void {
		if (this.started) return;
		this.started = true;
		if (
			typeof window === "undefined" ||
			typeof navigator === "undefined" ||
			typeof navigator.locks?.request !== "function" ||
			typeof window.BroadcastChannel !== "function"
		) {
			this.setStudentActiveTabSnapshot({ status: "unsupported" });
			return;
		}
		try {
			this.channel = new window.BroadcastChannel(
				STUDENT_ACTIVE_TAB_CHANNEL_NAME,
			);
			this.channel.addEventListener("message", this.onStudentActiveTabMessage);
			window.addEventListener("pagehide", this.onStudentActiveTabPageHide);
			window.addEventListener("pageshow", this.onStudentActiveTabPageShow);
			window.addEventListener("focus", this.onStudentActiveTabFocus);
			this.requestStudentActiveTabLock(false);
		} catch (error) {
			this.failStudentActiveTabCoordination(error);
		}
	}

	public stopStudentActiveTabCoordination(): void {
		if (!this.started) return;
		this.started = false;
		if (typeof window !== "undefined") {
			window.removeEventListener("pagehide", this.onStudentActiveTabPageHide);
			window.removeEventListener("pageshow", this.onStudentActiveTabPageShow);
			window.removeEventListener("focus", this.onStudentActiveTabFocus);
		}
		this.channel?.removeEventListener(
			"message",
			this.onStudentActiveTabMessage,
		);
		this.channel?.close();
		this.channel = null;
		this.releaseStudentActiveTabClaim("stop", "stopped");
	}

	public claimStudentActiveTab(): Promise<StudentActiveTabClaimResult> {
		switch (this.snapshot.status) {
			case "active":
				return Promise.resolve("already-active");
			case "unsupported":
				return Promise.resolve("unsupported");
			case "error":
				return Promise.resolve("error");
			case "starting":
			case "stopped":
				return Promise.resolve("cancelled");
			case "claiming":
				return this.lockClaim?.result ?? Promise.resolve("cancelled");
			case "blocked":
				return this.requestStudentActiveTabLock(true);
		}
	}

	/** Probes and explicit takeovers share one cancellable Web Lock claim. */
	private requestStudentActiveTabLock(
		takeover: boolean,
	): Promise<StudentActiveTabClaimResult> {
		let settle!: StudentActiveTabLockClaim["settle"];
		const result = new Promise<StudentActiveTabClaimResult>((resolve) => {
			settle = resolve;
		});
		const claim: StudentActiveTabLockClaim = {
			controller: new AbortController(),
			result,
			settle,
			requestId: createStudentActiveTabCoordinationId(),
		};
		this.lockClaim = claim;
		this.setStudentActiveTabSnapshot({
			status: takeover ? "claiming" : "starting",
		});
		if (takeover) {
			claim.timeoutId = window.setTimeout(() => {
				if (this.lockClaim !== claim || claim.release) return;
				claim.settle("timed-out");
				this.releaseStudentActiveTabClaim("stop", "blocked");
			}, STUDENT_ACTIVE_TAB_CLAIM_TIMEOUT_MS);
		}
		// Wait for this instance's prior callback to release before a Strict Mode replay.
		this.lockTask = this.lockTask.then(() =>
			this.runStudentActiveTabLockClaim(claim, takeover),
		);
		return result;
	}

	private async runStudentActiveTabLockClaim(
		claim: StudentActiveTabLockClaim,
		takeover: boolean,
	): Promise<void> {
		if (this.lockClaim !== claim) return;
		try {
			const request = navigator.locks.request(
				STUDENT_ACTIVE_TAB_LOCK_NAME,
				takeover
					? { mode: "exclusive", signal: claim.controller.signal }
					: { mode: "exclusive", ifAvailable: true },
				async (lock) => {
					if (this.lockClaim !== claim) return;
					if (!lock) {
						claim.settle("cancelled");
						this.lockClaim = null;
						this.setStudentActiveTabSnapshot({ status: "blocked" });
						this.postStudentActiveTabMessage({
							protocol: "single-active-tab/v1",
							type: "owner-query",
							requesterId: this.instanceId,
							requestId: claim.requestId,
						});
						return;
					}
					window.clearTimeout(claim.timeoutId);
					const released = new Promise<void>((resolve) => {
						claim.release = resolve;
					});
					this.ownerLeaseId = createStudentActiveTabCoordinationId();
					this.observedLeaseId = null;
					this.setStudentActiveTabSnapshot({ status: "active" });
					claim.settle("acquired");
					this.announceStudentActiveTabOwner();
					await released;
				},
			);
			if (takeover) {
				this.sendStudentActiveTabTakeover();
				this.postStudentActiveTabMessage({
					protocol: "single-active-tab/v1",
					type: "owner-query",
					requesterId: this.instanceId,
					requestId: claim.requestId,
				});
			}
			await request;
		} catch (error) {
			if (this.lockClaim !== claim) return;
			this.failStudentActiveTabCoordination(error);
			claim.settle("error");
		}
	}

	private releaseStudentActiveTabClaim(
		reason: StudentActiveTabReleaseReason,
		status: "blocked" | "stopped" | "error",
		result: StudentActiveTabClaimResult = "cancelled",
	): void {
		const claim = this.lockClaim;
		this.lockClaim = null;
		this.ownerLeaseId = null;
		this.observedLeaseId = null;
		if (claim) {
			window.clearTimeout(claim.timeoutId);
			claim.controller.abort();
			claim.settle(result);
			try {
				if (claim.release) this.releaseStudentRuntime(reason);
			} catch (error) {
				this.reportStudentActiveTabError(error);
			} finally {
				claim.release?.();
			}
		}
		this.setStudentActiveTabSnapshot({ status });
	}

	private readonly onStudentActiveTabMessage = (
		event: MessageEvent<unknown>,
	): void => {
		if (!isStudentActiveTabHandoffMessage(event.data)) return;
		const message = event.data;
		switch (message.type) {
			case "owner-query":
				if (message.requesterId !== this.instanceId)
					this.announceStudentActiveTabOwner();
				return;
			case "owner-announcement":
				if (message.ownerId === this.instanceId) return;
				this.observedLeaseId = message.leaseId;
				this.sendStudentActiveTabTakeover();
				return;
			case "takeover-request":
				// A delayed request must not release a newer owner after concurrent claims.
				if (
					message.requesterId !== this.instanceId &&
					message.targetLeaseId === this.ownerLeaseId
				) {
					this.releaseStudentActiveTabClaim("takeover", "blocked");
				}
		}
	};

	private announceStudentActiveTabOwner(): void {
		if (!this.ownerLeaseId) return;
		this.postStudentActiveTabMessage({
			protocol: "single-active-tab/v1",
			type: "owner-announcement",
			ownerId: this.instanceId,
			leaseId: this.ownerLeaseId,
		});
	}

	private sendStudentActiveTabTakeover(): void {
		const claim = this.lockClaim;
		if (
			this.snapshot.status !== "claiming" ||
			!claim ||
			claim.targetLeaseId ||
			!this.observedLeaseId
		)
			return;
		claim.targetLeaseId = this.observedLeaseId;
		this.postStudentActiveTabMessage({
			protocol: "single-active-tab/v1",
			type: "takeover-request",
			requesterId: this.instanceId,
			requestId: claim.requestId,
			targetLeaseId: claim.targetLeaseId,
		});
	}

	private postStudentActiveTabMessage(
		message: StudentActiveTabHandoffMessage,
	): void {
		try {
			this.channel?.postMessage(message);
		} catch (error) {
			this.failStudentActiveTabCoordination(error);
		}
	}

	private readonly onStudentActiveTabPageHide = (): void => {
		this.releaseStudentActiveTabClaim(
			"pagehide",
			this.snapshot.status === "unsupported" ? "stopped" : "blocked",
		);
	};

	private readonly onStudentActiveTabPageShow = (): void => {
		if (this.started && this.snapshot.status === "blocked")
			this.requestStudentActiveTabLock(false);
	};

	private readonly onStudentActiveTabFocus = (): void => {
		// The browser releases locks of crashed documents; retry when this tab is focused.
		if (this.started && this.snapshot.status === "blocked")
			this.requestStudentActiveTabLock(false);
	};

	private setStudentActiveTabSnapshot(
		next: StudentActiveTabCoordinationSnapshot,
	): void {
		if (
			this.snapshot.status === next.status &&
			this.snapshot.error === next.error
		)
			return;
		this.snapshot = next;
		for (const listener of this.listeners) {
			try {
				listener();
			} catch (error) {
				this.reportStudentActiveTabError(error);
			}
		}
	}

	private failStudentActiveTabCoordination(error: unknown): void {
		this.releaseStudentActiveTabClaim("stop", "error", "error");
		this.setStudentActiveTabSnapshot({ status: "error", error });
		this.reportStudentActiveTabError(error);
	}

	private reportStudentActiveTabError(error: unknown): void {
		try {
			console.error("[Student active tab] Coordination failed", error);
		} catch {
			// Reporting must not interrupt lock release.
		}
	}
}

export function deriveStudentActiveTabGateView(
	snapshot: StudentActiveTabCoordinationSnapshot,
): StudentActiveTabGateView {
	switch (snapshot.status) {
		case "active":
			return { type: "content" };
		case "blocked":
			return { type: "blocked", claimInProgress: false };
		case "claiming":
			return { type: "blocked", claimInProgress: true };
		case "unsupported":
			return { type: "unsupported" };
		case "error":
			return { type: "error", error: snapshot.error };
		case "stopped":
		case "starting":
			return { type: "loading" };
	}
}
