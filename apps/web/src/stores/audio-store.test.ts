import { afterEach, describe, expect, it, vi } from "vitest";
import { subscribeRehearsalOutputVolume, useAudioStore } from "./audio-store";

describe("Rehearsal output volume", () => {
	afterEach(() => {
		useAudioStore.getState().reset();
	});

	it("mutes and restores the last audible output level", () => {
		const audioStore = useAudioStore.getState();
		audioStore.setOutputVolume(0.35);

		useAudioStore.getState().toggleRehearsalOutputMute();
		expect(useAudioStore.getState().outputVolume).toBe(0);

		useAudioStore.getState().toggleRehearsalOutputMute();
		expect(useAudioStore.getState().outputVolume).toBe(0.35);
	});

	it("keeps the last audible level when the slider reaches zero", () => {
		const audioStore = useAudioStore.getState();
		audioStore.setOutputVolume(0.6);
		useAudioStore.getState().setOutputVolume(0);

		useAudioStore.getState().toggleRehearsalOutputMute();

		expect(useAudioStore.getState().outputVolume).toBe(0.6);
	});

	it("limits output volume to the browser audio range", () => {
		useAudioStore.getState().setOutputVolume(2);
		expect(useAudioStore.getState().outputVolume).toBe(1);

		useAudioStore.getState().setOutputVolume(-1);
		expect(useAudioStore.getState().outputVolume).toBe(0);
	});

	it("writes gain only when the output volume changes", () => {
		const applyOutputVolume = vi.fn();
		const unsubscribe = subscribeRehearsalOutputVolume(applyOutputVolume);

		useAudioStore.getState().setUserSpeaking(true);
		useAudioStore.getState().setLeiaSpeaking(true);
		useAudioStore.getState().setMuted(true);
		expect(applyOutputVolume).not.toHaveBeenCalled();

		useAudioStore.getState().setOutputVolume(0.4);
		expect(applyOutputVolume).toHaveBeenCalledExactlyOnceWith(0.4);

		unsubscribe();
		useAudioStore.getState().setOutputVolume(0.8);
		expect(applyOutputVolume).toHaveBeenCalledOnce();
	});
});
