import { describe, expect, it } from "vitest";
import { microphoneEnvelope } from "./microphone-level";

describe("microphone envelope", () => {
	it("rejects silence and the noise floor and responds to bipolar input immediately", () => {
		expect(microphoneEnvelope(new Float32Array(512), 0, 16)).toBe(0);
		expect(microphoneEnvelope(Float32Array.of(0.0005, -0.0005), 0, 16)).toBe(0);
		expect(microphoneEnvelope(Float32Array.of(0.01, -0.01), 0, 16)).toBeCloseTo(
			20 / 48,
		);
		expect(microphoneEnvelope(Float32Array.of(-1, 1), 0, 16)).toBe(1);
	});
	it("releases by elapsed time and reaches exact silence", () => {
		const silence = new Float32Array(512);
		const half = microphoneEnvelope(silence, 1, 16);
		expect(microphoneEnvelope(silence, half, 16)).toBeCloseTo(
			microphoneEnvelope(silence, 1, 32),
		);
		expect(microphoneEnvelope(silence, 1, 240)).toBe(0);
	});
});
