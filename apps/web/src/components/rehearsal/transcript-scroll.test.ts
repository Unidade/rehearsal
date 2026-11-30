import { describe, expect, it } from "vitest";
import { isRehearsalTranscriptViewportFollowingLatest } from "./transcript-scroll";

describe("isRehearsalTranscriptViewportFollowingLatest", () => {
	it("continues following streamed text near the latest turn", () => {
		expect(
			isRehearsalTranscriptViewportFollowingLatest({
				scrollHeight: 1_000,
				scrollTop: 430,
				clientHeight: 500,
			}),
		).toBe(true);
	});

	it("preserves the Student position while they read an earlier turn", () => {
		expect(
			isRehearsalTranscriptViewportFollowingLatest({
				scrollHeight: 1_000,
				scrollTop: 300,
				clientHeight: 500,
			}),
		).toBe(false);
	});
});
