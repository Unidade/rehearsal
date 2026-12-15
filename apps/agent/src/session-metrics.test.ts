import type { AgentMetrics } from '@livekit/agents';
import { LIVE_AGENT_FAILURE_CODE, LIVE_AGENT_FAILURE_STAGE } from '@rehearsal/shared';
import { describe, expect, it } from 'vitest';
import { createSessionMetrics } from './session-metrics.ts';

function llm(overrides: Partial<Extract<AgentMetrics, { type: 'llm_metrics' }>> = {}) {
  return {
    type: 'llm_metrics',
    label: 'google.LLM',
    requestId: 'req-1',
    timestamp: 0,
    durationMs: 900,
    ttftMs: 300,
    cancelled: false,
    completionTokens: 20,
    promptTokens: 100,
    promptCachedTokens: 0,
    totalTokens: 120,
    tokensPerSecond: 22,
    ...overrides,
  } satisfies AgentMetrics;
}

function tts(overrides: Partial<Extract<AgentMetrics, { type: 'tts_metrics' }>> = {}) {
  return {
    type: 'tts_metrics',
    label: 'fishaudio.TTS',
    requestId: 'req-1',
    timestamp: 0,
    ttfbMs: 400,
    durationMs: 1200,
    audioDurationMs: 3000,
    cancelled: false,
    charactersCount: 42,
    streamed: true,
    ...overrides,
  } satisfies AgentMetrics;
}

function eou(overrides: Partial<Extract<AgentMetrics, { type: 'eou_metrics' }>> = {}) {
  return {
    type: 'eou_metrics',
    timestamp: 0,
    endOfUtteranceDelayMs: 500,
    transcriptionDelayMs: 120,
    onUserTurnCompletedDelayMs: 5,
    lastSpeakingTimeMs: 0,
    ...overrides,
  } satisfies AgentMetrics;
}

describe('createSessionMetrics', () => {
  it('reports nothing for a session that never produced a turn', () => {
    expect(createSessionMetrics().summarize()).toEqual({
      endOfUtterance: undefined,
      transcription: undefined,
      llmTimeToFirstToken: undefined,
      ttsTimeToFirstByte: undefined,
      llmPromptTokens: 0,
      llmCompletionTokens: 0,
      ttsCharacters: 0,
      cancelledLlmRequests: 0,
      cancelledTtsRequests: 0,
      interruptions: 0,
      transcriptAppend: {
        latency: undefined,
        stored: 0,
        revoked: 0,
        failed: 0,
        skippedAfterFailure: 0,
      },
      recoverableProviderErrors: [],
      unsettledTranscriptTurns: 0,
    });
  });

  it('counts transcript appends by outcome and times every one of them', () => {
    const metrics = createSessionMetrics();
    metrics.recordTranscriptAppend({ durationMs: 40, outcome: 'stored' });
    metrics.recordTranscriptAppend({ durationMs: 60, outcome: 'stored' });
    metrics.recordTranscriptAppend({ durationMs: 10_000, outcome: 'failed' });
    metrics.recordTranscriptAppend({ durationMs: 30, outcome: 'revoked' });
    metrics.recordTranscriptTurnSkipped();
    metrics.recordTranscriptTurnSkipped();

    expect(metrics.summarize().transcriptAppend).toEqual({
      latency: { count: 4, meanMs: 2533, maxMs: 10_000 },
      stored: 2,
      revoked: 1,
      failed: 1,
      skippedAfterFailure: 2,
    });
  });

  it('reports turns left unsettled at close as the latest count', () => {
    const metrics = createSessionMetrics();
    metrics.recordUnsettledTranscriptTurns(3);
    metrics.recordUnsettledTranscriptTurns(1);
    expect(metrics.summarize().unsettledTranscriptTurns).toBe(1);
  });

  it('counts recoverable provider errors per stage and code, in first-seen order', () => {
    const metrics = createSessionMetrics();
    const code = LIVE_AGENT_FAILURE_CODE.PROVIDER_UNAVAILABLE;
    metrics.recordRecoverableProviderError({ stage: LIVE_AGENT_FAILURE_STAGE.TEXT_TO_SPEECH, code });
    metrics.recordRecoverableProviderError({ stage: LIVE_AGENT_FAILURE_STAGE.SPEECH_TO_TEXT, code });
    metrics.recordRecoverableProviderError({ stage: LIVE_AGENT_FAILURE_STAGE.TEXT_TO_SPEECH, code });

    expect(metrics.summarize().recoverableProviderErrors).toEqual([
      { stage: LIVE_AGENT_FAILURE_STAGE.TEXT_TO_SPEECH, code, count: 2 },
      { stage: LIVE_AGENT_FAILURE_STAGE.SPEECH_TO_TEXT, code, count: 1 },
    ]);
  });

  it('folds each latency series into a count, a mean and a max', () => {
    const metrics = createSessionMetrics();
    metrics.record(llm({ ttftMs: 200 }));
    metrics.record(llm({ ttftMs: 400 }));
    metrics.record(llm({ ttftMs: 900 }));

    expect(metrics.summarize().llmTimeToFirstToken).toEqual({
      count: 3,
      meanMs: 500,
      maxMs: 900,
    });
  });

  it('accumulates token and character totals across turns', () => {
    const metrics = createSessionMetrics();
    metrics.record(llm({ promptTokens: 100, completionTokens: 20 }));
    metrics.record(llm({ promptTokens: 150, completionTokens: 30 }));
    metrics.record(tts({ charactersCount: 42 }));
    metrics.record(tts({ charactersCount: 58 }));

    const summary = metrics.summarize();
    expect(summary.llmPromptTokens).toBe(250);
    expect(summary.llmCompletionTokens).toBe(50);
    expect(summary.ttsCharacters).toBe(100);
  });

  it('reads both delays out of one end-of-utterance metric', () => {
    const metrics = createSessionMetrics();
    metrics.record(eou({ endOfUtteranceDelayMs: 800, transcriptionDelayMs: 200 }));

    const summary = metrics.summarize();
    expect(summary.endOfUtterance).toEqual({ count: 1, meanMs: 800, maxMs: 800 });
    expect(summary.transcription).toEqual({ count: 1, meanMs: 200, maxMs: 200 });
  });

  /**
   * A cancelled synthesis reports `ttfbMs: 0` because no byte was ever
   * produced. Averaging that in would report a TTS that got faster every time
   * the Student interrupted it.
   */
  it('keeps stages that never ran out of the latency means', () => {
    const metrics = createSessionMetrics();
    metrics.record(tts({ ttfbMs: 600 }));
    metrics.record(tts({ ttfbMs: 0, cancelled: true }));

    const summary = metrics.summarize();
    expect(summary.ttsTimeToFirstByte).toEqual({ count: 1, meanMs: 600, maxMs: 600 });
    expect(summary.cancelledTtsRequests).toBe(1);
  });

  it('counts interruptions as the incremental totals the detector reports', () => {
    const metrics = createSessionMetrics();
    metrics.record({
      type: 'interruption_metrics',
      timestamp: 0,
      totalDuration: 30,
      predictionDuration: 10,
      detectionDelay: 40,
      numInterruptions: 1,
      numBackchannels: 0,
      numRequests: 1,
    });
    metrics.record({
      type: 'interruption_metrics',
      timestamp: 0,
      totalDuration: 30,
      predictionDuration: 10,
      detectionDelay: 40,
      numInterruptions: 2,
      numBackchannels: 1,
      numRequests: 2,
    });

    expect(metrics.summarize().interruptions).toBe(3);
  });

});
