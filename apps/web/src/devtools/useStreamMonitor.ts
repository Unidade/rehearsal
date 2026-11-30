import { useEffect, useRef, useState } from "react";

export interface StreamMonitor {
	/** 0–1 RMS level of the stream, sampled on every animation frame. */
	level: number;
	/** Peak level over the last few seconds, so short bursts stay readable. */
	peak: number;
}

/**
 * Measures a MediaStream's level and, optionally, plays it back to the
 * speakers.
 *
 * Playback is what tells apart "the microphone is granted but silent" from "the
 * microphone works and something downstream is dropping it" — the level meter
 * alone cannot distinguish a dead device from a quiet room. It is opt-in and
 * defaults to off because monitoring the microphone through the speakers feeds
 * straight back into it.
 */
export function useStreamMonitor(
	stream: MediaStream | null,
	{ playback = false, volume = 0.6 }: { playback?: boolean; volume?: number },
): StreamMonitor {
	const [level, setLevel] = useState(0);
	const [peak, setPeak] = useState(0);
	const peakRef = useRef({ value: 0, at: 0 });

	useEffect(() => {
		if (!stream || stream.getAudioTracks().length === 0) {
			setLevel(0);
			setPeak(0);
			return;
		}

		const context = new AudioContext();
		const source = context.createMediaStreamSource(stream);
		const analyser = context.createAnalyser();
		analyser.fftSize = 1024;
		analyser.smoothingTimeConstant = 0.6;
		source.connect(analyser);

		const gain = context.createGain();
		gain.gain.value = playback ? volume : 0;
		// Even at zero gain the graph must reach a destination or Chrome may not
		// pull audio through the analyser at all.
		analyser.connect(gain);
		gain.connect(context.destination);

		void context.resume();

		const samples = new Float32Array(analyser.fftSize);
		let frame = 0;

		const tick = () => {
			analyser.getFloatTimeDomainData(samples);
			let sum = 0;
			for (const sample of samples) sum += sample * sample;
			const rms = Math.sqrt(sum / samples.length);
			setLevel(rms);

			const now = performance.now();
			if (rms >= peakRef.current.value || now - peakRef.current.at > 2000) {
				peakRef.current = { value: rms, at: now };
				setPeak(rms);
			}
			frame = requestAnimationFrame(tick);
		};
		frame = requestAnimationFrame(tick);

		return () => {
			cancelAnimationFrame(frame);
			source.disconnect();
			analyser.disconnect();
			gain.disconnect();
			void context.close();
		};
	}, [stream, playback, volume]);

	return { level, peak };
}
