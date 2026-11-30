import type { RemoteAudioTrack } from "livekit-client";

type LiveAgentPlaybackTrack = Pick<
	RemoteAudioTrack,
	| "sid"
	| "attach"
	| "detach"
	| "setVolume"
	| "setAudioContext"
	| "setWebAudioPlugins"
>;

export interface LiveAgentAudioPlayback {
	readonly track: LiveAgentPlaybackTrack;
	/** Spectrum of the audio actually being rendered; drives the avatar's mouth. */
	readonly analyser: AnalyserNode;
	setVolume(volume: number): void;
	close(): void;
}

/** Enough resolution to separate the three voice bands lipsync estimates from. */
const LIPSYNC_FFT_SIZE = 1024;

/**
 * Attach one subscribed Agent track to browser playback, with the lipsync
 * analyser inside the same graph.
 *
 * The analyser is a LiveKit plugin node, so playback and lipsync use one managed
 * graph and one autoplay lifecycle. LiveKit builds this chain:
 * source → analyser → gain → destination. The samples that move the mouth
 * are therefore the samples in the rendered path, and `setVolume` controls the
 * gain in that path.
 */
export function openLiveAgentAudioPlayback(
	track: LiveAgentPlaybackTrack,
	volume: number,
	audioContext: AudioContext,
	createAudioElement: () => HTMLAudioElement = () =>
		document.createElement("audio"),
	mountAudioElement: (element: HTMLAudioElement) => void = (element) =>
		document.body.append(element),
): LiveAgentAudioPlayback {
	const analyser = audioContext.createAnalyser();
	analyser.fftSize = LIPSYNC_FFT_SIZE;
	// Both are declared before `attach`, which is what builds the chain: doing it
	// in this order builds it once, already containing the analyser.
	track.setAudioContext(audioContext);
	track.setWebAudioPlugins([analyser]);

	const element = createAudioElement();
	element.autoplay = true;
	element.hidden = true;
	element.setAttribute("playsinline", "");
	// The element stays the SDK's handle on the stream and is deliberately left
	// muted once a context is set; the audible path is the graph above it.
	track.attach(element);
	// Apply volume after `attach()`, because that call creates LiveKit's gain node.
	// This order is required for an initial value of zero: LiveKit stores zero
	// before attachment but its attachment path does not apply that falsy value.
	track.setVolume(volume);
	mountAudioElement(element);

	return {
		track,
		analyser,
		setVolume(nextVolume) {
			track.setVolume(nextVolume);
		},
		close() {
			track.detach(element);
			track.setWebAudioPlugins([]);
			track.setAudioContext(undefined);
			element.pause();
			element.srcObject = null;
			element.remove();
		},
	};
}
