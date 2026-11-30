import { afterEach, describe, expect, it, vi } from "vitest";

describe("unlockRehearsalAudioContextsFromUserGesture", () => {
	afterEach(() => {
		vi.unstubAllGlobals();
		vi.resetModules();
	});

	it("creates the shared playback context before it resumes contexts", async () => {
		const resume = vi.fn(async () => {});
		const constructorSpy = vi.fn();
		const context = {
			state: "suspended",
			resume,
		};
		function AudioContextConstructor() {
			constructorSpy();
			return context;
		}
		vi.stubGlobal("window", {
			AudioContext: AudioContextConstructor,
		});

		const { unlockRehearsalAudioContextsFromUserGesture } = await import(
			"./browser-audio"
		);
		await unlockRehearsalAudioContextsFromUserGesture();

		expect(constructorSpy).toHaveBeenCalledOnce();
		expect(resume).toHaveBeenCalledOnce();
	});
});
