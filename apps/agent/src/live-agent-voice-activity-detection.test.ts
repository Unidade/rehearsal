import {
  audioFramesFromFile,
  initializeLogger,
  type VAD,
  type VADEvent,
  VADEventType,
} from '@livekit/agents';
import * as silero from '@livekit/agents-plugin-silero';
import { AudioFrame } from '@livekit/rtc-node';
import { ReadableStream } from 'node:stream/web';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/** RoomIO's default input rate; `main.ts` does not override it, so Silero resamples to 16 kHz. */
const LIVE_AGENT_ROOM_INPUT_SAMPLE_RATE = 24_000;
/** The room audio stream delivers WebRTC's 10 ms frames. */
const LIVE_AGENT_ROOM_INPUT_FRAME_SAMPLES = LIVE_AGENT_ROOM_INPUT_SAMPLE_RATE / 100;

/**
 * The Fish pt-BR fixture the live agent hop measurements already use. Its
 * first 1.7 s hold the opening phrase and are cut inside the pause after it.
 */
const PORTUGUESE_GREETING_FIXTURE_PATH = fileURLToPath(
  new URL('../../web/scripts/fixtures/avatar-lipsync-fish-pt-br.mp3', import.meta.url),
);
const PORTUGUESE_GREETING_CLIP_MS = 1_700;
/** Longer than Silero's 550 ms minimum silence, so the greeting must end inside it. */
const PORTUGUESE_GREETING_TRAILING_SILENCE_MS = 1_500;
const DIGITAL_SILENCE_MS = 2_000;
/**
 * The 24 to 16 kHz resampler inside the Silero stream holds back a few samples
 * until more audio arrives, so the final window may never be analysed.
 */
const SILERO_RESAMPLER_HOLDBACK_ALLOWANCE_MS = 100;
const SILERO_TEST_TIMEOUT_MS = 30_000;

function convertRoomInputMillisecondsToSamples(milliseconds: number) {
  return (milliseconds * LIVE_AGENT_ROOM_INPUT_SAMPLE_RATE) / 1000;
}

/** Decodes with the SDK's bundled ffmpeg at the room input rate; no provider is called. */
async function decodePortugueseGreetingClip() {
  const clip = new Int16Array(convertRoomInputMillisecondsToSamples(PORTUGUESE_GREETING_CLIP_MS));
  let decodedSamples = 0;
  // The whole file is read so ffmpeg exits on its own; only the clip is kept.
  for await (const frame of audioFramesFromFile(PORTUGUESE_GREETING_FIXTURE_PATH, {
    sampleRate: LIVE_AGENT_ROOM_INPUT_SAMPLE_RATE,
    numChannels: 1,
  })) {
    const remainingClipSamples = clip.length - decodedSamples;
    if (remainingClipSamples > 0) {
      clip.set(frame.data.subarray(0, remainingClipSamples), decodedSamples);
    }
    decodedSamples += frame.samplesPerChannel;
  }
  expect(decodedSamples, 'the speech fixture did not decode').toBeGreaterThanOrEqual(clip.length);
  return clip;
}

function splitIntoLiveAgentRoomInputFrames(samples: Int16Array) {
  const frames: AudioFrame[] = [];
  for (let offset = 0; offset < samples.length; offset += LIVE_AGENT_ROOM_INPUT_FRAME_SAMPLES) {
    const data = samples.slice(offset, offset + LIVE_AGENT_ROOM_INPUT_FRAME_SAMPLES);
    frames.push(new AudioFrame(data, LIVE_AGENT_ROOM_INPUT_SAMPLE_RATE, 1, data.length));
  }
  return frames;
}

/**
 * Streams the audio through the detector the way AgentSession does, and reads
 * events until the audio has been analysed. Event timestamps count analysed
 * audio rather than wall-clock time, so the outcome does not depend on speed.
 */
async function analyseWithLiveAgentVoiceActivityDetector(detector: VAD, samples: Int16Array) {
  const stream = detector.stream();
  stream.updateInputStream(ReadableStream.from(splitIntoLiveAgentRoomInputFrames(samples)));
  const analysisCompleteMs =
    (samples.length * 1000) / LIVE_AGENT_ROOM_INPUT_SAMPLE_RATE -
    SILERO_RESAMPLER_HOLDBACK_ALLOWANCE_MS;
  const events: VADEvent[] = [];
  let analysedThroughMs = 0;
  try {
    while (analysedThroughMs < analysisCompleteMs) {
      const next = await stream.next();
      if (next.done) throw new Error('the Silero stream closed before the audio was analysed');
      events.push(next.value);
      if (next.value.type === VADEventType.INFERENCE_DONE) {
        analysedThroughMs = next.value.timestamp;
      }
    }
  } finally {
    // AgentSession's own teardown for the VAD stream of a closing session.
    stream.detachInputStream();
    stream.close();
  }
  return events;
}

function readSpeechBoundaries(events: VADEvent[]) {
  return events
    .filter(
      (event) =>
        event.type === VADEventType.START_OF_SPEECH || event.type === VADEventType.END_OF_SPEECH,
    )
    .map(({ type, timestamp }) => ({ type, timestamp }));
}

describe('live agent Silero voice activity detection', () => {
  let voiceActivityDetector: VAD;

  beforeAll(async () => {
    initializeLogger({ pretty: false, level: 'silent' });
    // The same call, with the same defaults, as the worker's `prewarm`.
    voiceActivityDetector = await silero.VAD.load();
  }, SILERO_TEST_TIMEOUT_MS);

  afterAll(async () => {
    await voiceActivityDetector?.close();
  });

  it('reports no speech in digital silence', { timeout: SILERO_TEST_TIMEOUT_MS }, async () => {
    const events = await analyseWithLiveAgentVoiceActivityDetector(
      voiceActivityDetector,
      new Int16Array(convertRoomInputMillisecondsToSamples(DIGITAL_SILENCE_MS)),
    );
    const inferences = events.filter((event) => event.type === VADEventType.INFERENCE_DONE);

    expect(inferences.length).toBeGreaterThan(0);
    expect(inferences.filter((event) => event.speaking)).toEqual([]);
    expect(readSpeechBoundaries(events)).toEqual([]);
  });

  it(
    'detects where a spoken Portuguese greeting starts and ends',
    { timeout: SILERO_TEST_TIMEOUT_MS },
    async () => {
      const greeting = await decodePortugueseGreetingClip();
      const audio = new Int16Array(
        greeting.length +
          convertRoomInputMillisecondsToSamples(PORTUGUESE_GREETING_TRAILING_SILENCE_MS),
      );
      audio.set(greeting);

      const boundaries = readSpeechBoundaries(
        await analyseWithLiveAgentVoiceActivityDetector(voiceActivityDetector, audio),
      );

      // Every start is closed by an end before the trailing silence runs out.
      expect(boundaries.length).toBeGreaterThanOrEqual(2);
      expect(boundaries.map(({ type }) => type)).toEqual(
        boundaries.map((_, index) =>
          index % 2 === 0 ? VADEventType.START_OF_SPEECH : VADEventType.END_OF_SPEECH,
        ),
      );
      expect(boundaries.length % 2).toBe(0);
      // Speech starts inside the greeting, and the trailing silence ends it.
      expect(boundaries[0]?.timestamp).toBeLessThan(PORTUGUESE_GREETING_CLIP_MS);
      expect(boundaries.at(-1)?.timestamp).toBeGreaterThan(PORTUGUESE_GREETING_CLIP_MS);
    },
  );

  it('measures speech boundaries under gain, noise, frame shifts and playback leakage', {
    timeout: SILERO_TEST_TIMEOUT_MS,
  }, async () => {
    const greeting = await decodePortugueseGreetingClip();
    const rate = LIVE_AGENT_ROOM_INPUT_SAMPLE_RATE;
    const samples = convertRoomInputMillisecondsToSamples;
    let seed = 27;
    const noise = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 2 ** 32 - 0.5;
    };
    const attenuate = (decibels: number) => greeting.map((value) => value * 10 ** (decibels / 20));
    const paused = new Int16Array(greeting.length * 2 + samples(850));
    paused.set(greeting);
    paused.set(greeting, greeting.length + samples(850));
    const hesitation = new Int16Array(greeting.length + samples(250));
    const split = samples(750);
    hesitation.set(greeting.subarray(0, split));
    hesitation.set(greeting.subarray(split), split + samples(250));
    const cases = [
      { name: 'clean', audio: greeting, expected: 1 },
      { name: 'half-frame shift', audio: greeting, expected: 1, shiftMs: 5 },
      { name: 'pause', audio: paused, expected: 2 },
      { name: 'hesitation', audio: hesitation, expected: 1 },
      {
        name: 'hum',
        audio: greeting.map((_, i) => 800 * Math.sin((2 * Math.PI * 60 * i) / rate)),
        expected: 0,
      },
      { name: 'noise', audio: greeting.map(() => noise() * 2200), expected: 0 },
      {
        name: 'clicks',
        audio: greeting.map((_, i) => (i % samples(200) < 200 ? noise() * 14000 : 0)),
        expected: 0,
      },
      {
        name: 'mixed',
        audio: greeting.map((value) => Math.max(-32768, Math.min(32767, value + noise() * 1500))),
        expected: 1,
      },
      { name: '-20 dB', audio: attenuate(-20), expected: 1 },
      // Stress probes report failures without requiring them to persist.
      { name: '-35 dB', audio: attenuate(-35) },
      { name: '-50 dB', audio: attenuate(-50) },
      {
        name: 'playback only',
        audio: greeting.map((value, i) => 0.09 * value + 0.04 * (greeting[i - samples(100)] ?? 0)),
      },
    ];
    for (const probe of cases) {
      const startMs = 500 + (probe.shiftMs ?? 0);
      const endMs = startMs + (probe.audio.length * 1000) / rate;
      // Keep the buffer frame-aligned even when the speech begins halfway through a frame.
      const input = new Int16Array(
        samples(500 + PORTUGUESE_GREETING_TRAILING_SILENCE_MS) + probe.audio.length,
      );
      input.set(probe.audio, samples(startMs));
      const boundaries = readSpeechBoundaries(
        await analyseWithLiveAgentVoiceActivityDetector(voiceActivityDetector, input),
      );
      const first = boundaries[0];
      const last = boundaries.at(-1);
      console.info(
        JSON.stringify({
          fixture: probe.name,
          boundariesMs: boundaries.map((event) => event.timestamp),
          onsetFromClipStartMs: first ? first.timestamp - startMs : null,
          endFromClipEndMs: last ? last.timestamp - endMs : null,
        }),
      );
      expect(boundaries.length % 2, probe.name).toBe(0);
      for (const [index, event] of boundaries.entries()) {
        expect(event.type, probe.name).toBe(
          index % 2 === 0 ? VADEventType.START_OF_SPEECH : VADEventType.END_OF_SPEECH,
        );
      }
      if (probe.expected !== undefined) {
        expect(boundaries, probe.name).toHaveLength(probe.expected * 2);
        if (probe.expected > 0) {
          expect(first?.timestamp, probe.name).toBeLessThan(startMs + PORTUGUESE_GREETING_CLIP_MS);
          expect(last?.timestamp, probe.name).toBeGreaterThan(endMs);
        }
      }
    }
  });
});
