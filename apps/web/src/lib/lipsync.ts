/** Causal audio-driven animation: restrained articulation blends, one easing stage, no lookahead. */
import { VISEMES, type VisemeValue } from "./visemes";

export { VISEMES, type VisemeValue };
const AVATAR_VISEME_VALUES = Object.values(VISEMES);
const AVATAR_SPECTRUM_BINS = 256;
const AVATAR_MAXIMUM_MORPH_WEIGHT = 0.68;

/** 100–8000 Hz byte spectrum, with optional linear PCM RMS for an accurate silence gate. */
export type FrequencyDataSource = ((buffer: Uint8Array) => void) & {
	readRms?: () => number;
};

function createAvatarVisemeWeights(): Record<VisemeValue, number> {
	return Object.fromEntries(
		AVATAR_VISEME_VALUES.map((name) => [name, 0]),
	) as Record<VisemeValue, number>;
}

/** Independent instances let the inspection tool run exactly the production algorithm. */
export function createAvatarLipsyncEngine() {
	const spectrum = new Uint8Array(AVATAR_SPECTRUM_BINS);
	const weights = createAvatarVisemeWeights();
	const articulation = createAvatarVisemeWeights();
	const target = createAvatarVisemeWeights();
	let envelope = 0;
	let speaking = false;
	let strength = 0.85;
	let jaw = 0;

	return {
		weights: weights as Readonly<Record<VisemeValue, number>>,
		getJawOpen: () => jaw,
		setStrength(value: number) {
			strength = Number.isFinite(value)
				? Math.max(0, Math.min(1, value))
				: 0.85;
		},
		reset() {
			envelope = 0;
			jaw = 0;
			speaking = false;
			for (const name of AVATAR_VISEME_VALUES)
				weights[name] = articulation[name] = 0;
		},
		advance(source: FrequencyDataSource | null, elapsedMilliseconds: number) {
			const dt = Number.isFinite(elapsedMilliseconds)
				? Math.max(0, Math.min(250, elapsedMilliseconds))
				: 0;
			let low = 0;
			let mid = 0;
			let high = 0;
			let rms = 0;
			if (source) {
				source(spectrum);
				// Byte spectra are logarithmic. Convert before comparing energy; zero is silence.
				for (let i = 0; i < spectrum.length; i++) {
					const amplitude = AVATAR_SPECTRUM_AMPLITUDES[spectrum[i]];
					if (i < 26) low += amplitude;
					else if (i < 94) mid += amplitude;
					else high += amplitude;
				}
				low /= 26;
				mid /= 68;
				high /= 162;
				rms = source.readRms ? source.readRms() : Math.max(low, mid, high) * 3;
			}
			if (!Number.isFinite(rms)) rms = 0;
			// Hysteresis avoids chatter at the noise floor, without holding the mouth open in pauses.
			speaking = source !== null && rms > (speaking ? 0.004 : 0.008);
			const level = speaking
				? Math.min(1, Math.max(0, (rms - 0.004) / 0.116))
				: 0;
			const desiredEnvelope = Math.sqrt(level);
			const envelopeBlend =
				1 - Math.exp(-dt / (desiredEnvelope > envelope ? 35 : 85));
			envelope += (desiredEnvelope - envelope) * envelopeBlend;
			if (envelope < 0.0001) envelope = 0;

			if (speaking) {
				for (const name of AVATAR_VISEME_VALUES) target[name] = 0;
				const total = low + mid + high + 1e-9;
				const front = mid / total;
				const rounded = low / total;
				const hiss = high / total;
				// Soft families, not phoneme recognition. No random consonants or additive full poses.
				target[VISEMES.aa] = 0.35 + rounded * 0.35;
				target[VISEMES.E] = front * 0.65;
				target[VISEMES.O] = rounded * 0.3;
				target[VISEMES.U] = rounded * 0.12;
				target[VISEMES.SS] = hiss * 0.8;
				let sum = 0;
				let currentSum = 0;
				for (const name of AVATAR_VISEME_VALUES) {
					sum += target[name];
					currentSum += articulation[name];
				}
				// First pose is immediately available; only the envelope eases the speech onset.
				const articulationBlend = currentSum === 0 ? 1 : 1 - Math.exp(-dt / 65);
				for (const name of AVATAR_VISEME_VALUES) {
					articulation[name] +=
						(target[name] / sum - articulation[name]) * articulationBlend;
				}
			}
			// Preserve the last articulation while releasing to rest. Changing to aa at the end pops.
			for (const name of AVATAR_VISEME_VALUES) {
				weights[name] =
					articulation[name] *
					envelope *
					AVATAR_MAXIMUM_MORPH_WEIGHT *
					strength;
			}
			jaw = weights[VISEMES.aa] * 0.45 + weights[VISEMES.E] * 0.2;
		},
	};
}

// Precompute the logarithmic conversion once, outside the frame loop.
const AVATAR_SPECTRUM_AMPLITUDES = Float32Array.from(
	{ length: 256 },
	(_, byte) => (byte === 0 ? 0 : 10 ** ((-100 + (byte / 255) * 70) / 20)),
);

/**
 * What an avatar scene reads each frame: one engine fed by one audio input.
 * The Student's Rehearsal has exactly one, `rehearsalAvatarLipsyncDriver`; an
 * authoring preview creates its own, so a voice sample never moves the
 * practice avatar's mouth and live speech never moves the preview's.
 */
export interface AvatarLipsyncDriver {
	readonly weights: Readonly<Record<VisemeValue, number>>;
	getJawOpen(): number;
	/** Advances by the wall time since the previous frame. */
	advanceAvatarLipsyncFrame(): void;
	connectFrequencySource(read: FrequencyDataSource): void;
	/** Releases smoothly to rest on completion, interruption, or teardown. */
	disconnectFrequencySource(): void;
}

export function createAvatarLipsyncDriver(): AvatarLipsyncDriver {
	const engine = createAvatarLipsyncEngine();
	let frequencySource: FrequencyDataSource | null = null;
	let lastFrameAt = 0;
	return {
		weights: engine.weights,
		getJawOpen: engine.getJawOpen,
		advanceAvatarLipsyncFrame() {
			const now = performance.now();
			engine.advance(
				frequencySource,
				lastFrameAt === 0 ? 16 : now - lastFrameAt,
			);
			lastFrameAt = now;
		},
		connectFrequencySource(read) {
			frequencySource = read;
		},
		disconnectFrequencySource() {
			frequencySource = null;
		},
	};
}

/** The Student practice scene's speech; only the Rehearsal's audio feeds it. */
export const rehearsalAvatarLipsyncDriver = createAvatarLipsyncDriver();

export function connectFrequencySourceToLipsync(read: FrequencyDataSource) {
	rehearsalAvatarLipsyncDriver.connectFrequencySource(read);
}
/** Release smoothly on completion, interruption, or teardown. */
export function disconnectLipsyncInput() {
	rehearsalAvatarLipsyncDriver.disconnectFrequencySource();
}

/** One analyser window, no FFT smoothing stacked on the animation easing, no audio buffering. */
export function frequencySourceFromAnalyser(
	analyser: AnalyserNode,
): FrequencyDataSource {
	analyser.smoothingTimeConstant = 0;
	analyser.minDecibels = -100;
	analyser.maxDecibels = -30;
	const raw = new Uint8Array(analyser.frequencyBinCount);
	const samples = new Float32Array(analyser.fftSize);
	const binWidth = analyser.context.sampleRate / analyser.fftSize;
	const indices = Uint16Array.from({ length: AVATAR_SPECTRUM_BINS }, (_, i) =>
		Math.min(
			raw.length - 1,
			Math.round((100 + (7900 * i) / (AVATAR_SPECTRUM_BINS - 1)) / binWidth),
		),
	);
	const read: FrequencyDataSource = (buffer) => {
		analyser.getByteFrequencyData(raw);
		for (let i = 0; i < buffer.length; i++) buffer[i] = raw[indices[i]];
	};
	read.readRms = () => {
		analyser.getFloatTimeDomainData(samples);
		let power = 0;
		for (const sample of samples) power += sample * sample;
		return Math.sqrt(power / samples.length);
	};
	return read;
}
