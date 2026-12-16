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
});
