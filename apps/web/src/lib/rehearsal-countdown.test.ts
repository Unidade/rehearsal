import { afterEach, describe, expect, it, vi } from "vitest";
import {
	calculateRehearsalCountdownRemainingMs,
	createRehearsalCountdownClockSample,
} from "./rehearsal-countdown";

describe("Rehearsal countdown rendering", () => {
	const serverTimeMs = Date.parse("2026-10-13T12:00:00.000Z");
	const deadlineMs = serverTimeMs + 60_000;
	const sample = createRehearsalCountdownClockSample(
		{
			serverTime: new Date(serverTimeMs).toISOString(),
			effectiveConversationEndAt: new Date(deadlineMs).toISOString(),
		},
		1000,
	);

	afterEach(() => vi.useRealTimers());

	it("has no running countdown before the server establishes a conversation end", () => {
		const readyClock = createRehearsalCountdownClockSample(
			{
				serverTime: new Date(serverTimeMs).toISOString(),
				effectiveConversationEndAt: null,
			},
			1000,
		);
		expect(
			calculateRehearsalCountdownRemainingMs(readyClock, 121_000),
		).toBeNull();
	});

	it("counts down the server budget despite a wrong or changed browser date", () => {
		vi.useFakeTimers();
		vi.setSystemTime(serverTimeMs + 3_600_000);
		expect(calculateRehearsalCountdownRemainingMs(sample, 1000)).toBe(60_000);
		vi.setSystemTime(serverTimeMs - 3_600_000);
		expect(calculateRehearsalCountdownRemainingMs(sample, 16_000)).toBe(45_000);
	});

	it("reaches zero after a suspended tab resumes beyond the deadline", () => {
		expect(calculateRehearsalCountdownRemainingMs(sample, 121_000)).toBe(0);
	});

	it("uses a refreshed server clock and extended deadline", () => {
		expect(calculateRehearsalCountdownRemainingMs(sample, 61_000)).toBe(0);
		expect(
			calculateRehearsalCountdownRemainingMs(
				{
					deadlineMs: deadlineMs + 60_000,
					serverTimeMs: deadlineMs,
					receivedAtMonotonicMs: 61_000,
				},
				76_000,
			),
		).toBe(45_000);
	});
});
