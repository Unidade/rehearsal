import { describe, expect, it } from "vitest";
import {
	createAvatarLipsyncEngine,
	type FrequencyDataSource,
	VISEMES,
} from "./lipsync";

function createSpeechSource(
	rms: number,
	low = 220,
	mid = 170,
	high = 80,
): FrequencyDataSource {
	const source: FrequencyDataSource = (buffer) => {
		for (let i = 0; i < buffer.length; i++)
			buffer[i] = i < 26 ? low : i < 94 ? mid : high;
	};
	source.readRms = () => rms;
	return source;
}
function totalWeight(engine: ReturnType<typeof createAvatarLipsyncEngine>) {
	return Object.values(engine.weights).reduce((sum, value) => sum + value, 0);
}

describe("avatar causal speech animation", () => {
	it("starts visibly in the first frame without a full-strength pose, even for clipped speech", () => {
		const engine = createAvatarLipsyncEngine();
		const source = createSpeechSource(1);
		engine.advance(source, 1000 / 60);
		expect(totalWeight(engine)).toBeGreaterThan(0.1);
		expect(totalWeight(engine)).toBeLessThan(0.3);
		for (let i = 0; i < 300; i++) engine.advance(source, 1000 / 60);
		expect(totalWeight(engine)).toBeLessThanOrEqual(0.68);
		expect(engine.weights[VISEMES.PP]).toBe(0);
		expect(engine.weights[VISEMES.TH]).toBe(0);
	});
	it("ignores room noise and silent PCM even when the spectrum contains stale energy", () => {
		const engine = createAvatarLipsyncEngine();
		for (let i = 0; i < 60; i++) engine.advance(createSpeechSource(0.003), 16);
		expect(totalWeight(engine)).toBe(0);
		engine.advance(createSpeechSource(0, 255, 255, 255), 16);
		expect(totalWeight(engine)).toBe(0);
	});
	it("releases monotonically after interruption, preserves articulation, and reaches exact rest", () => {
		const engine = createAvatarLipsyncEngine();
		for (let i = 0; i < 60; i++)
			engine.advance(createSpeechSource(0.1, 80, 120, 240), 16);
		const ratio = engine.weights[VISEMES.SS] / totalWeight(engine);
		let previous = totalWeight(engine);
		engine.advance(null, 16);
		expect(totalWeight(engine)).toBeGreaterThan(0);
		for (let i = 0; i < 30; i++) {
			engine.advance(null, 16);
			const current = totalWeight(engine);
			expect(current).toBeLessThan(previous);
			expect(engine.weights[VISEMES.SS] / current).toBeCloseTo(ratio, 8);
			previous = current;
		}
		expect(previous).toBeLessThan(0.005);
		for (let i = 0; i < 60; i++) engine.advance(null, 16);
		expect(totalWeight(engine)).toBe(0);
	});
	it("keeps onset and release consistent at 30, 60 and 120 fps", () => {
		const results = [30, 60, 120].map((fps) => {
			const engine = createAvatarLipsyncEngine();
			for (let i = 0; i < fps / 10; i++)
				engine.advance(createSpeechSource(0.08), 1000 / fps);
			const onset = totalWeight(engine);
			for (let i = 0; i < fps / 10; i++) engine.advance(null, 1000 / fps);
			return { onset, release: totalWeight(engine) };
		});
		for (const result of results) {
			expect(result.onset).toBeCloseTo(results[0].onset, 8);
			expect(result.release).toBeCloseTo(results[0].release, 8);
		}
	});
	it("crossfades changing spectra within the shared deformation budget", () => {
		const engine = createAvatarLipsyncEngine();
		for (let i = 0; i < 60; i++) engine.advance(createSpeechSource(0.12), 16);
		const before = engine.weights[VISEMES.SS];
		engine.advance(createSpeechSource(0.12, 40, 80, 255), 16);
		expect(engine.weights[VISEMES.SS]).toBeGreaterThan(before);
		expect(engine.weights[VISEMES.aa]).toBeGreaterThan(0);
		for (let i = 0; i < 300; i++) {
			engine.advance(
				createSpeechSource(0.12, i % 2 ? 255 : 20, 130, i % 2 ? 20 : 255),
				16,
			);
			expect(totalWeight(engine)).toBeLessThanOrEqual(0.68);
		}
	});
	it("handles bad timing, resets between avatars, and keeps instances independent", () => {
		const engine = createAvatarLipsyncEngine();
		engine.advance(createSpeechSource(0.1), Number.NaN);
		expect(totalWeight(engine)).toBe(0);
		engine.advance(createSpeechSource(0.1), 16);
		expect(totalWeight(createAvatarLipsyncEngine())).toBe(0);
		engine.reset();
		expect(totalWeight(engine)).toBe(0);
		expect(engine.getJawOpen()).toBe(0);
		engine.advance(createSpeechSource(Number.NaN), 16);
		expect(totalWeight(engine)).toBe(0);
	});
});
