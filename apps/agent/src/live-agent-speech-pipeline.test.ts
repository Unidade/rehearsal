import { initializeLogger } from '@livekit/agents';
import type * as silero from '@livekit/agents-plugin-silero';
import type { LiveAgentSpeechPipeline } from '@rehearsal/shared/contracts/live-agent';
import { beforeAll, describe, expect, it } from 'vitest';
import { createLiveAgentSpeechPipeline } from './live-agent-speech-pipeline.ts';

const RECORDED_PORTUGUESE_PIPELINE: LiveAgentSpeechPipeline = {
  locale: 'pt-BR',
  stt: {
    provider: 'deepgram', model: 'flux-general-multi', languageHint: 'pt',
    connection: { timeoutMs: 10_000, maxRetry: 3, retryIntervalMs: 2_000 },
  },
  llm: {
    provider: 'deepseek', model: 'deepseek-flash', thinking: 'disabled', maxCompletionTokens: null,
    connection: { timeoutMs: 5_000, maxRetry: 1, retryIntervalMs: 500 },
  },
  tts: {
    provider: 'fish', model: 's3-pro-free', voiceId: 'recorded-voice',
    connection: { timeoutMs: 9_000, maxRetry: 2, retryIntervalMs: 1_000 },
  },
  turnHandling: { turnDetection: 'stt', interruption: 'vad', preemptiveGeneration: true, maxUnrecoverableErrors: 3 },
};

/** The factory only passes the VAD through; no model is loaded in a unit test. */
const residentVoiceActivityDetector = Object.freeze({}) as silero.VAD;

describe('createLiveAgentSpeechPipeline', () => {
  beforeAll(() => {
    initializeLogger({ pretty: false, level: 'silent' });
    // The plugins read their keys at construction; no request is made here.
    process.env.DEEPGRAM_API_KEY ??= 'test-deepgram-key';
    process.env.FISH_API_KEY ??= 'test-fish-key';
  });

  it('builds every stage from the recorded setup', () => {
    const pipeline = createLiveAgentSpeechPipeline(RECORDED_PORTUGUESE_PIPELINE, {
      vad: residentVoiceActivityDetector,
      credentials: { deepSeekApiKey: 'test-deepseek-key' },
    });

    expect(pipeline.llm.model).toBe('deepseek-flash');
    expect(pipeline.sessionOptions.stt.model).toBe('flux-general-multi');
    expect(pipeline.sessionOptions.vad).toBe(residentVoiceActivityDetector);
    expect(pipeline.sessionOptions.transcriptionTimeout).toBe(5000);
    expect(pipeline.sessionOptions.turnHandling).toEqual({
      turnDetection: 'stt',
      interruption: { mode: 'vad' },
      preemptiveGeneration: { enabled: true },
    });
  });

  it('states every same-provider retry budget instead of inheriting SDK defaults', () => {
    const pipeline = createLiveAgentSpeechPipeline(RECORDED_PORTUGUESE_PIPELINE, {
      vad: residentVoiceActivityDetector,
      credentials: { deepSeekApiKey: 'test-deepseek-key' },
    });

    expect(pipeline.sessionOptions.connOptions).toEqual({
      sttConnOptions: { timeoutMs: 10_000, maxRetry: 3, retryIntervalMs: 2_000 },
      llmConnOptions: { timeoutMs: 5_000, maxRetry: 1, retryIntervalMs: 500 },
      ttsConnOptions: { timeoutMs: 9_000, maxRetry: 2, retryIntervalMs: 1_000 },
      maxUnrecoverableErrors: 3,
    });
  });
});
