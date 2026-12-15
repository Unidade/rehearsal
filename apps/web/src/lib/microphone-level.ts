import { getSharedAudioContext } from "./browser-audio";

/** Map −60…−12 dBFS to the meter range. Instant attack, 45 ms release. */
export function microphoneEnvelope(
	samples: Float32Array,
	previous: number,
	elapsedMs: number,
) {
	let energy = 0;
	for (let i = 0; i < samples.length; i++) energy += samples[i] * samples[i];
	const power = energy / samples.length;
	const level =
		power <= 1e-6 ? 0 : Math.min(1, (10 * Math.log10(power) + 60) / 48);
	const next = Math.max(level, previous * Math.exp(-elapsedMs / 45));
	return next < 0.01 ? 0 : next;
}

/** Borrow both track and playback context. Never route input to speakers. */
export function observeMicrophoneLevel(
	track: MediaStreamTrack,
	draw: (level: number, time: number) => void,
) {
	const context = getSharedAudioContext();
	const source = context.createMediaStreamSource(new MediaStream([track]));
	const analyser = context.createAnalyser();
	analyser.fftSize = 512;
	const samples = new Float32Array(analyser.fftSize);
	source.connect(analyser);
	let frame = 0,
		previous = 0,
		lastTime = 0;
	function tick(time: number) {
		if (
			track.readyState === "ended" ||
			track.muted ||
			!track.enabled ||
			context.state !== "running"
		) {
			previous = 0;
		} else {
			analyser.getFloatTimeDomainData(samples);
			previous = microphoneEnvelope(samples, previous, time - lastTime);
		}
		lastTime = time;
		draw(previous, time);
		frame = requestAnimationFrame(tick);
	}
	frame = requestAnimationFrame(tick);
	return () => {
		cancelAnimationFrame(frame);
		source.disconnect();
		analyser.disconnect();
	};
}
