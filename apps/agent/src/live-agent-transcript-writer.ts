/** How one transcript append ended, as the session reports it. */
export const LIVE_AGENT_TRANSCRIPT_APPEND_OUTCOME = {
  /** The API stored the turn. */
  STORED: 'stored',
  /** The API refused the token: Stop or the Rehearsal's end already happened. Not a loss. */
  REVOKED: 'revoked',
  /** The append threw. The turn was not stored and the attempt is ending. */
  FAILED: 'failed',
} as const;

export type LiveAgentTranscriptAppendOutcome =
  (typeof LIVE_AGENT_TRANSCRIPT_APPEND_OUTCOME)[keyof typeof LIVE_AGENT_TRANSCRIPT_APPEND_OUTCOME];

export type LiveAgentTranscriptWriterOptions<Turn> = {
  /**
   * Stores one turn. Resolves with the outcome when the API answered, and
   * rejects only when the turn could not be stored for a reason other than the
   * session having been revoked.
   */
  appendTurn: (turn: Turn) => Promise<LiveAgentTranscriptAppendOutcome>;
  /** Called once, at the first rejected append. Turns after it are not written. */
  onAppendFailed: (error: unknown) => void;
  observeAppend: (observation: {
    durationMs: number;
    outcome: LiveAgentTranscriptAppendOutcome;
  }) => void;
  observeSkippedTurn: () => void;
  /** How long `drain` waits for queued writes before reporting them unsettled. */
  drainTimeoutMs: number;
};

export type LiveAgentTranscriptWriter<Turn> = {
  enqueue: (turn: Turn) => void;
  /**
   * Waits up to the drain timeout for queued writes. Returns how many turns
   * were still unsettled when the wait ended; zero means every turn settled.
   */
  drain: () => Promise<{ unsettledTurns: number }>;
};

/**
 * Writes transcript turns one at a time, in the order the conversation
 * produced them. The API gives each stored message the next sequence number,
 * so two appends in flight could land out of order and the transcript would
 * no longer read as the conversation.
 *
 * The first failed append latches. Every later turn is skipped and counted
 * rather than written after a hole, and the attempt ends through
 * `onAppendFailed`. No write is retried here: the retry policy lives in the
 * provider budgets, not in Evidence persistence.
 */
export function createLiveAgentTranscriptWriter<Turn>(
  options: LiveAgentTranscriptWriterOptions<Turn>,
): LiveAgentTranscriptWriter<Turn> {
  let writes: Promise<void> = Promise.resolve();
  let persistenceFailed = false;
  let full = false;
  let unsettledTurns = 0;
  const writeTurn = async (turn: Turn) => {
    if (persistenceFailed) {
      options.observeSkippedTurn();
      return;
    }
    const startedAt = performance.now();
    let outcome: LiveAgentTranscriptAppendOutcome;
    try {
      outcome = await options.appendTurn(turn);
    } catch (error) {
      persistenceFailed = true;
      if (!full) options.onAppendFailed(error);
      options.observeAppend({
        durationMs: performance.now() - startedAt,
        outcome: LIVE_AGENT_TRANSCRIPT_APPEND_OUTCOME.FAILED,
      });
      return;
    }
    options.observeAppend({ durationMs: performance.now() - startedAt, outcome });
  };

  return {
    enqueue(turn) {
      // Preserve the accepted prefix. Refuse overload before retaining more content.
      if (full || persistenceFailed || unsettledTurns >= 64) {
        if (!full && !persistenceFailed) {
          full = true;
          options.onAppendFailed(new Error('Transcript queue capacity reached'));
        }
        options.observeSkippedTurn();
        return;
      }
      unsettledTurns += 1;
      writes = writes
        .then(() => writeTurn(turn))
        // A fault in an observer must not stop the queue for later turns.
        .catch(() => {
          console.error('live agent transcript writer fault');
        })
        .finally(() => {
          unsettledTurns -= 1;
        });
    },
    async drain() {
      // The SDK can deliver another item during a slow append. Follow the
      // moving tail without giving each new turn a fresh shutdown budget.
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(true), options.drainTimeoutMs);
      });
      try {
        while (unsettledTurns > 0) {
          if (await Promise.race([writes, timeout])) break;
        }
        return { unsettledTurns };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
