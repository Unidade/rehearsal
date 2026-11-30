import type { AgentMetrics } from '@livekit/agents';

/**
 * One latency series, folded as it arrives.
 *
 * Only four numbers are kept per series rather than the samples themselves.
 * Recording is then O(1) in both time and memory, which is what lets `record`
 * sit directly on the `MetricsCollected` event: the handler runs on the
 * session's own task, so anything that allocated per turn — a sample array, a
 * percentile sketch — would grow inside a live conversation and charge the
 * cost to the Student's turn latency. Mean and max are enough to tell a slow
 * provider from a slow turn, and the per-turn detail is already in the debug
 * line each event writes.
 */
type LatencySeries = {
  count: number;
  totalMs: number;
  maxMs: number;
  lastMs: number;
};

function emptySeries(): LatencySeries {
  return { count: 0, totalMs: 0, maxMs: 0, lastMs: 0 };
}

function observe(series: LatencySeries, valueMs: number): void {
  // Providers report 0 for a stage that never ran — a turn with no detected
  // end of speech, a synthesis cancelled before its first byte. Folding those
  // in would drag every mean toward zero and hide the slow turns.
  if (!Number.isFinite(valueMs) || valueMs <= 0) return;
  series.count += 1;
  series.totalMs += valueMs;
  series.lastMs = valueMs;
  if (valueMs > series.maxMs) series.maxMs = valueMs;
}

function summarizeSeries(series: LatencySeries): SeriesSummary | undefined {
  if (series.count === 0) return undefined;
  return {
    count: series.count,
    meanMs: Math.round(series.totalMs / series.count),
    maxMs: Math.round(series.maxMs),
  };
}

export type SeriesSummary = {
  count: number;
  meanMs: number;
  maxMs: number;
};

export type SessionMetricsSummary = {
  /** Time from the Student falling silent to the turn being called complete. */
  endOfUtterance: SeriesSummary | undefined;
  /** Time to obtain the final transcript after the Student stopped speaking. */
  transcription: SeriesSummary | undefined;
  /** Time to first token from the Stakeholder model. */
  llmTimeToFirstToken: SeriesSummary | undefined;
  /** Time to first synthesized audio byte. */
  ttsTimeToFirstByte: SeriesSummary | undefined;
  llmPromptTokens: number;
  llmCompletionTokens: number;
  ttsCharacters: number;
  cancelledLlmRequests: number;
  cancelledTtsRequests: number;
  interruptions: number;
};

export type SessionMetrics = {
  /** Fold one framework metric into the running totals. Allocation-free. */
  record: (metrics: AgentMetrics) => void;
  /** The whole session as one flat object, for a single log line at close. */
  summarize: () => SessionMetricsSummary;
};

/**
 * The Agent's own view of where a turn's latency went.
 *
 * Nothing here leaves the worker process: no API write, no provider call, no
 * timer. The summary is read once, when the session is already closing, so a
 * Rehearsal never waits on measurement.
 */
export function createSessionMetrics(): SessionMetrics {
  const endOfUtterance = emptySeries();
  const transcription = emptySeries();
  const llmTimeToFirstToken = emptySeries();
  const ttsTimeToFirstByte = emptySeries();
  let llmPromptTokens = 0;
  let llmCompletionTokens = 0;
  let ttsCharacters = 0;
  let cancelledLlmRequests = 0;
  let cancelledTtsRequests = 0;
  let interruptions = 0;

  return {
    record(metrics) {
      switch (metrics.type) {
        case 'eou_metrics':
          observe(endOfUtterance, metrics.endOfUtteranceDelayMs);
          observe(transcription, metrics.transcriptionDelayMs);
          return;
        case 'llm_metrics':
          observe(llmTimeToFirstToken, metrics.ttftMs);
          llmPromptTokens += metrics.promptTokens;
          llmCompletionTokens += metrics.completionTokens;
          if (metrics.cancelled) cancelledLlmRequests += 1;
          return;
        case 'tts_metrics':
          observe(ttsTimeToFirstByte, metrics.ttfbMs);
          ttsCharacters += metrics.charactersCount;
          if (metrics.cancelled) cancelledTtsRequests += 1;
          return;
        case 'interruption_metrics':
          interruptions += metrics.numInterruptions;
          return;
        default:
          // stt/vad/avatar/realtime series are not read yet. Ignored rather
          // than logged: this runs per turn.
          return;
      }
    },
    summarize: () => ({
      endOfUtterance: summarizeSeries(endOfUtterance),
      transcription: summarizeSeries(transcription),
      llmTimeToFirstToken: summarizeSeries(llmTimeToFirstToken),
      ttsTimeToFirstByte: summarizeSeries(ttsTimeToFirstByte),
      llmPromptTokens,
      llmCompletionTokens,
      ttsCharacters,
      cancelledLlmRequests,
      cancelledTtsRequests,
      interruptions,
    }),
  };
}
