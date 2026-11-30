import type { RehearsalClock } from "@rehearsal/shared/contracts/rehearsal";

/** A rendering anchor for the API clock, independent of browser wall-clock drift. */
export type RehearsalCountdownClockSample = {
	deadlineMs: number | null;
	serverTimeMs: number;
	receivedAtMonotonicMs: number;
};

export function createRehearsalCountdownClockSample(
	clock: Pick<RehearsalClock, "serverTime" | "effectiveConversationEndAt">,
	receivedAtMonotonicMs: number,
): RehearsalCountdownClockSample {
	return {
		deadlineMs:
			clock.effectiveConversationEndAt === null
				? null
				: Date.parse(clock.effectiveConversationEndAt),
		serverTimeMs: Date.parse(clock.serverTime),
		receivedAtMonotonicMs,
	};
}

export function calculateRehearsalCountdownRemainingMs(
	clockSample: RehearsalCountdownClockSample,
	currentMonotonicMs: number,
): number | null {
	if (clockSample.deadlineMs === null) return null;
	const elapsedMs = Math.max(
		0,
		currentMonotonicMs - clockSample.receivedAtMonotonicMs,
	);
	return Math.max(
		0,
		clockSample.deadlineMs - clockSample.serverTimeMs - elapsedMs,
	);
}
