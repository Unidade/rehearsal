import { describe, expect, it, vi } from 'vitest';
import {
  createLiveAgentTranscriptWriter,
  LIVE_AGENT_TRANSCRIPT_APPEND_OUTCOME,
  type LiveAgentTranscriptAppendOutcome,
} from './live-agent-transcript-writer.ts';

type TestTurn = { id: string };

function createRecordingWriter(
  appendTurn: (turn: TestTurn) => Promise<LiveAgentTranscriptAppendOutcome>,
  drainTimeoutMs = 1_000,
) {
  const stored: string[] = [];
  const failures: unknown[] = [];
  const observations: { durationMs: number; outcome: LiveAgentTranscriptAppendOutcome }[] = [];
  let skipped = 0;
  const writer = createLiveAgentTranscriptWriter<TestTurn>({
    appendTurn: async (turn) => {
      const outcome = await appendTurn(turn);
      if (outcome === LIVE_AGENT_TRANSCRIPT_APPEND_OUTCOME.STORED) stored.push(turn.id);
      return outcome;
    },
    onAppendFailed: (error) => failures.push(error),
    observeAppend: (observation) => observations.push(observation),
    observeSkippedTurn: () => {
      skipped += 1;
    },
    drainTimeoutMs,
  });
  return {
    writer,
    stored,
    failures,
    observations,
    skipped: () => skipped,
  };
}

const storeEverything = async () => LIVE_AGENT_TRANSCRIPT_APPEND_OUTCOME.STORED;

describe('LiveAgent transcript writer', () => {
  it('writes turns one at a time in the order they were enqueued', async () => {
    const started: string[] = [];
    const { writer, stored } = createRecordingWriter(async (turn) => {
      started.push(turn.id);
      await new Promise((resolve) => setTimeout(resolve, turn.id === 'first' ? 15 : 0));
      return LIVE_AGENT_TRANSCRIPT_APPEND_OUTCOME.STORED;
    });

    writer.enqueue({ id: 'first' });
    writer.enqueue({ id: 'second' });
    const { unsettledTurns } = await writer.drain();

    expect(unsettledTurns).toBe(0);
    expect(started).toEqual(['first', 'second']);
    expect(stored).toEqual(['first', 'second']);
  });

  it('latches after a failed append, reports it once, and skips every later turn', async () => {
    const failure = new Error('transcript refused');
    const { writer, stored, failures, observations, skipped } = createRecordingWriter(
      async (turn) => {
        if (turn.id === 'second') throw failure;
        return LIVE_AGENT_TRANSCRIPT_APPEND_OUTCOME.STORED;
      },
    );

    writer.enqueue({ id: 'first' });
    writer.enqueue({ id: 'second' });
    writer.enqueue({ id: 'third' });
    writer.enqueue({ id: 'fourth' });
    const { unsettledTurns } = await writer.drain();

    expect(unsettledTurns).toBe(0);
    expect(stored).toEqual(['first']);
    expect(failures).toEqual([failure]);
    expect(skipped()).toBe(2);
    expect(observations.map((observation) => observation.outcome)).toEqual([
      LIVE_AGENT_TRANSCRIPT_APPEND_OUTCOME.STORED,
      LIVE_AGENT_TRANSCRIPT_APPEND_OUTCOME.FAILED,
    ]);
  });

  it('does not latch on a revoked session, so the writer keeps its place in the queue', async () => {
    const { writer, failures, observations } = createRecordingWriter(async (turn) =>
      turn.id === 'after-stop'
        ? LIVE_AGENT_TRANSCRIPT_APPEND_OUTCOME.REVOKED
        : LIVE_AGENT_TRANSCRIPT_APPEND_OUTCOME.STORED,
    );

    writer.enqueue({ id: 'before-stop' });
    writer.enqueue({ id: 'after-stop' });
    await writer.drain();

    expect(failures).toEqual([]);
    expect(observations.map((observation) => observation.outcome)).toEqual([
      LIVE_AGENT_TRANSCRIPT_APPEND_OUTCOME.STORED,
      LIVE_AGENT_TRANSCRIPT_APPEND_OUTCOME.REVOKED,
    ]);
  });

  it('waits for a final SDK turn queued while a previous append drains', async () => {
    const first = Promise.withResolvers<LiveAgentTranscriptAppendOutcome>();
    const last = Promise.withResolvers<LiveAgentTranscriptAppendOutcome>();
    const { writer, stored } = createRecordingWriter((turn) =>
      turn.id === 'first' ? first.promise : last.promise,
    );
    writer.enqueue({ id: 'first' });
    const closing = writer.drain();
    writer.enqueue({ id: 'last' });
    first.resolve(LIVE_AGENT_TRANSCRIPT_APPEND_OUTCOME.STORED);
    await new Promise<void>((resolve) => setImmediate(resolve));
    last.resolve(LIVE_AGENT_TRANSCRIPT_APPEND_OUTCOME.STORED);
    expect(await closing).toEqual({ unsettledTurns: 0 });
    expect(stored).toEqual(['first', 'last']);
  });

  it('keeps the original deadline when a late turn stalls', async () => {
    vi.useFakeTimers();
    try {
      const { writer, stored } = createRecordingWriter(async () => {
        await new Promise((resolve) => setTimeout(resolve, 80));
        return LIVE_AGENT_TRANSCRIPT_APPEND_OUTCOME.STORED;
      }, 100);
      writer.enqueue({ id: 'first' });
      const closing = writer.drain();
      await vi.advanceTimersByTimeAsync(50);
      writer.enqueue({ id: 'late' });
      await vi.advanceTimersByTimeAsync(50);
      expect(await closing).toEqual({ unsettledTurns: 1 });
      expect(stored).toEqual(['first']);
      await vi.advanceTimersByTimeAsync(60);
      expect(stored).toEqual(['first', 'late']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('gives up waiting after the drain timeout and reports the turns still unsettled', async () => {
    const { writer, stored } = createRecordingWriter(
      () => new Promise<LiveAgentTranscriptAppendOutcome>(() => undefined),
      20,
    );

    writer.enqueue({ id: 'stalled' });
    writer.enqueue({ id: 'queued' });
    const { unsettledTurns } = await writer.drain();

    expect(unsettledTurns).toBe(2);
    expect(stored).toEqual([]);
  });

  it('drains an empty queue immediately with nothing unsettled', async () => {
    const { writer, observations } = createRecordingWriter(storeEverything);
    expect(await writer.drain()).toEqual({ unsettledTurns: 0 });
    expect(observations).toEqual([]);
  });

  it('records the latency of each append, including the failed one', async () => {
    const { writer, observations } = createRecordingWriter(async (turn) => {
      if (turn.id === 'fail') throw new Error('boom');
      await new Promise((resolve) => setTimeout(resolve, 5));
      return LIVE_AGENT_TRANSCRIPT_APPEND_OUTCOME.STORED;
    });

    writer.enqueue({ id: 'ok' });
    writer.enqueue({ id: 'fail' });
    await writer.drain();

    expect(observations).toHaveLength(2);
    expect(observations[0]?.durationMs).toBeGreaterThan(0);
    expect(observations[1]?.outcome).toBe(LIVE_AGENT_TRANSCRIPT_APPEND_OUTCOME.FAILED);
  });

  it('keeps the accepted prefix and refuses overflow once', async () => {
    const { writer, failures, stored, skipped } = createRecordingWriter(storeEverything);
    for (let index = 0; index < 66; index++) writer.enqueue({ id: String(index) });
    await writer.drain();
    expect(failures).toHaveLength(1);
    expect(stored).toHaveLength(64);
    expect(stored.at(-1)).toBe('63');
    expect(skipped()).toBe(2);
  });
});
