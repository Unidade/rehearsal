import { describe, expect, it, vi } from "vitest";
import {
	createRehearsalMicrophoneSystemMuteSource,
	isRehearsalMicrophoneSystemMuteHintVisible,
} from "./rehearsal-microphone-system-mute";

/** Stands in for the LiveKit-published `MediaStreamTrack`. */
class FakeMicrophoneTrack extends EventTarget {
	muted = false;
	readyState: MediaStreamTrackState = "live";

	muteBySystem() {
		this.muted = true;
		this.dispatchEvent(new Event("mute"));
	}

	unmuteBySystem() {
		this.muted = false;
		this.dispatchEvent(new Event("unmute"));
	}

	end() {
		this.readyState = "ended";
		this.dispatchEvent(new Event("ended"));
	}
}

/** Mirrors what `useSyncExternalStore` does: subscribe, then read on change. */
function observe(track: FakeMicrophoneTrack | null) {
	const source = createRehearsalMicrophoneSystemMuteSource(track);
	const onChange = vi.fn();
	const unsubscribe = source.subscribe(onChange);
	return { source, onChange, unsubscribe };
}

describe("createRehearsalMicrophoneSystemMuteSource", () => {
	it("follows native mute and unmute of the published track", () => {
		const track = new FakeMicrophoneTrack();
		const { source, onChange } = observe(track);
		expect(source.getSnapshot()).toBe(false);

		track.muteBySystem();
		expect(onChange).toHaveBeenCalledTimes(1);
		expect(source.getSnapshot()).toBe(true);

		track.unmuteBySystem();
		expect(onChange).toHaveBeenCalledTimes(2);
		expect(source.getSnapshot()).toBe(false);
	});

	it("reads a track that was already muted before subscribing", () => {
		const track = new FakeMicrophoneTrack();
		track.muted = true;
		expect(observe(track).source.getSnapshot()).toBe(true);
	});

	it("leaves an ended track to the runtime's microphone failure", () => {
		const track = new FakeMicrophoneTrack();
		const { source, onChange } = observe(track);
		track.muteBySystem();
		track.end();
		expect(onChange).toHaveBeenCalledTimes(2);
		expect(source.getSnapshot()).toBe(false);
	});

	it("is unmuted and inert without a track after teardown", () => {
		const { source, unsubscribe } = observe(null);
		expect(source.getSnapshot()).toBe(false);
		expect(unsubscribe).not.toThrow();
	});

	it("removes every listener it added on unsubscribe", () => {
		const track = new FakeMicrophoneTrack();
		const add = vi.spyOn(track, "addEventListener");
		const remove = vi.spyOn(track, "removeEventListener");
		const { onChange, unsubscribe } = observe(track);

		unsubscribe();
		expect(remove.mock.calls).toEqual(add.mock.calls);

		track.muteBySystem();
		track.unmuteBySystem();
		expect(onChange).not.toHaveBeenCalled();
	});

	it("ignores a replaced track's late events and reads the new one", () => {
		const replaced = new FakeMicrophoneTrack();
		const previous = observe(replaced);
		replaced.muteBySystem();
		expect(previous.source.getSnapshot()).toBe(true);

		// LiveKit restarted the track: React drops the old source, then
		// subscribes to the new track's.
		previous.unsubscribe();
		const restarted = new FakeMicrophoneTrack();
		const current = observe(restarted);

		replaced.unmuteBySystem();
		replaced.muteBySystem();
		expect(previous.onChange).toHaveBeenCalledTimes(1);
		expect(current.onChange).not.toHaveBeenCalled();
		expect(current.source.getSnapshot()).toBe(false);
	});
});

describe("isRehearsalMicrophoneSystemMuteHintVisible", () => {
	it("shows only while Live, system-muted and not muted by the Student", () => {
		expect(
			isRehearsalMicrophoneSystemMuteHintVisible({
				phase: "live",
				isUserMuted: false,
				isSystemMuted: true,
			}),
		).toBe(true);
		expect(
			isRehearsalMicrophoneSystemMuteHintVisible({
				phase: "live",
				isUserMuted: true,
				isSystemMuted: true,
			}),
		).toBe(false);
		expect(
			isRehearsalMicrophoneSystemMuteHintVisible({
				phase: "live",
				isUserMuted: false,
				isSystemMuted: false,
			}),
		).toBe(false);
		for (const phase of [
			"connecting",
			"interrupted",
			"conversation-closed",
			"audio-error",
		] as const) {
			expect(
				isRehearsalMicrophoneSystemMuteHintVisible({
					phase,
					isUserMuted: false,
					isSystemMuted: true,
				}),
			).toBe(false);
		}
	});
});
