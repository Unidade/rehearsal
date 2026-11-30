import type { RemoteAudioTrack } from "livekit-client";
import { describe, expect, it, vi } from "vitest";
import { openLiveAgentAudioPlayback } from "./live-agent-audio-playback";

type PlaybackTrack = Pick<
	RemoteAudioTrack,
	| "sid"
	| "attach"
	| "detach"
	| "setVolume"
	| "setAudioContext"
	| "setWebAudioPlugins"
>;

function createLiveAgentAudioPlaybackFixture() {
	const element = Object.assign({} as HTMLAudioElement, {
		autoplay: false,
		hidden: false,
		pause: vi.fn(),
		remove: vi.fn(),
		setAttribute: vi.fn(),
		srcObject: {} as MediaProvider,
	});
	const analyser = { fftSize: 0 } as AnalyserNode;
	const audioContext = Object.assign({} as AudioContext, {
		createAnalyser: vi.fn(() => analyser),
	});
	const track: PlaybackTrack = {
		sid: "audio-track-1",
		attach: vi.fn(),
		detach: vi.fn(),
		setVolume: vi.fn(),
		setAudioContext: vi.fn(),
		setWebAudioPlugins: vi.fn(),
	};
	return { element, analyser, audioContext, track };
}

describe("openLiveAgentAudioPlayback", () => {
	it("attaches the subscribed Agent track and releases it on close", () => {
		const { element, audioContext, track } =
			createLiveAgentAudioPlaybackFixture();
		const mountAudioElement = vi.fn();

		const playback = openLiveAgentAudioPlayback(
			track,
			0.6,
			audioContext,
			() => element,
			mountAudioElement,
		);

		expect(track.setVolume).toHaveBeenCalledWith(0.6);
		expect(track.attach).toHaveBeenCalledWith(element);
		expect(element.autoplay).toBe(true);
		expect(element.hidden).toBe(true);
		expect(element.setAttribute).toHaveBeenCalledWith("playsinline", "");
		expect(mountAudioElement).toHaveBeenCalledWith(element);

		playback.close();
		expect(track.detach).toHaveBeenCalledWith(element);
		expect(element.pause).toHaveBeenCalledOnce();
		expect(element.srcObject).toBeNull();
		expect(element.remove).toHaveBeenCalledOnce();
	});

	/** The analyser belongs to the same SDK-managed graph as audible playback. */
	it("registers the lipsync analyser as a plugin on the playback graph before attaching", () => {
		const { element, analyser, audioContext, track } =
			createLiveAgentAudioPlaybackFixture();
		const callOrder: string[] = [];
		vi.mocked(track.setAudioContext).mockImplementation(() => {
			callOrder.push("setAudioContext");
		});
		vi.mocked(track.setWebAudioPlugins).mockImplementation(() => {
			callOrder.push("setWebAudioPlugins");
		});
		vi.mocked(track.attach).mockImplementation(((el: HTMLMediaElement) => {
			callOrder.push("attach");
			return el;
		}) as RemoteAudioTrack["attach"]);
		vi.mocked(track.setVolume).mockImplementation(() => {
			callOrder.push("setVolume");
		});

		const playback = openLiveAgentAudioPlayback(
			track,
			1,
			audioContext,
			() => element,
			vi.fn(),
		);

		expect(playback.analyser).toBe(analyser);
		expect(analyser.fftSize).toBe(1024);
		expect(track.setAudioContext).toHaveBeenCalledWith(audioContext);
		expect(track.setWebAudioPlugins).toHaveBeenCalledWith([analyser]);
		expect(callOrder).toEqual([
			"setAudioContext",
			"setWebAudioPlugins",
			"attach",
			"setVolume",
		]);

		playback.close();
		expect(track.setWebAudioPlugins).toHaveBeenLastCalledWith([]);
		expect(track.setAudioContext).toHaveBeenLastCalledWith(undefined);
	});

	it("applies an initial zero volume after attachment creates the graph gain", () => {
		const { element, audioContext, track } =
			createLiveAgentAudioPlaybackFixture();
		const callOrder: string[] = [];
		vi.mocked(track.attach).mockImplementation(((el: HTMLMediaElement) => {
			callOrder.push("attach");
			return el;
		}) as RemoteAudioTrack["attach"]);
		vi.mocked(track.setVolume).mockImplementation((volume) => {
			callOrder.push(`setVolume:${volume}`);
		});

		openLiveAgentAudioPlayback(track, 0, audioContext, () => element, vi.fn());

		expect(callOrder).toEqual(["attach", "setVolume:0"]);
	});

	it("drives volume through the track so the graph gain follows it", () => {
		const { element, audioContext, track } =
			createLiveAgentAudioPlaybackFixture();
		const playback = openLiveAgentAudioPlayback(
			track,
			1,
			audioContext,
			() => element,
			vi.fn(),
		);

		playback.setVolume(0.25);
		expect(track.setVolume).toHaveBeenLastCalledWith(0.25);
	});
});
