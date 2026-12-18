import { expect, it } from "vitest";
import {
	AVATAR_FRAME_QUALITY,
	createAvatarFrameBudget,
} from "./avatar-frame-budget";

const { FULL, REDUCED, PACED } = AVATAR_FRAME_QUALITY;

function createFrames() {
	const sample = createAvatarFrameBudget();
	/** Feeds equal frames and answers the quality after the last one. */
	return (count: number, seconds: number, visible = true) => {
		let quality = sample(seconds, visible);
		for (let i = 1; i < count; i++) quality = sample(seconds, visible);
		return quality;
	};
}

it("adapts only after sustained visible delays and restores slowly", () => {
	const frames = createFrames();
	expect(frames(100, 0.2, false)).toBe(FULL);
	expect(frames(15, 0.1)).toBe(FULL);
	expect(frames(1, 0.1)).toBe(REDUCED);
	expect(frames(239, 0.016)).toBe(REDUCED);
	expect(frames(1, 0.016)).toBe(FULL);
});

it("paces draws only when reduced resolution is still slow", () => {
	const keepsUpWhenReduced = createFrames();
	expect(keepsUpWhenReduced(16, 0.045)).toBe(REDUCED);
	expect(keepsUpWhenReduced(400, 1 / 30)).toBe(REDUCED);

	const staysSlow = createFrames();
	expect(staysSlow(16, 0.09)).toBe(REDUCED);
	expect(staysSlow(15, 0.057)).toBe(REDUCED);
	expect(staysSlow(1, 0.057)).toBe(PACED);
	expect(staysSlow(400, 0.057)).toBe(PACED);
});

it("stays paced while draws still delay some frames", () => {
	const frames = createFrames();
	frames(32, 0.057);
	for (let draw = 0; draw < 200; draw++) {
		frames(3, 0.016);
		expect(frames(1, 0.043)).toBe(PACED);
	}
});

it("recovers one step at a time and waits longer after each recovery", () => {
	const frames = createFrames();
	expect(frames(32, 0.057)).toBe(PACED);
	expect(frames(240, 0.016)).toBe(REDUCED);
	expect(frames(479, 0.016)).toBe(REDUCED);
	expect(frames(1, 0.016)).toBe(FULL);
	expect(frames(16, 0.057)).toBe(REDUCED);
	expect(frames(959, 0.016)).toBe(REDUCED);
	expect(frames(1, 0.016)).toBe(FULL);
});

it("keeps a normal 30 Hz scene and ignores isolated stalls", () => {
	const frames = createFrames();
	for (let i = 0; i < 160; i++)
		expect(frames(1, i % 12 === 0 ? 0.3 : 1 / 30)).toBe(FULL);
});
