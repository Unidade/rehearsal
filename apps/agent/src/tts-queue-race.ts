/**
 * A barge-in must not take the worker process down with it.
 *
 * `@livekit/agents-plugin-fishaudio` pushes synthesized audio straight from
 * its websocket `message` handler into the speech queue:
 *
 *     } else if (event === 'audio') {
 *       for (const frame of bstream.write(audio)) {
 *         this.queue.put({ ... });   // tts.js
 *       }
 *
 * When the Student interrupts, the framework closes that queue, but Fish Audio
 * keeps delivering the audio it had already generated. The next frame makes
 * `AsyncIterableQueue.put` throw `Queue is closed`, and because the throw
 * happens inside an EventEmitter callback there is no promise to reject and no
 * `try` above it — Node takes it as an uncaught exception and kills the
 * process. Observed in the worker log as a stack trace and a bare
 * `Node.js v24.19.0` immediately after `playout completed with interrupt`.
 *
 * The damage is not the lost audio, which was being discarded anyway: it is
 * that the process dies before `AgentSession`'s error handling runs, so the
 * Rehearsal never learns the Agent is gone and the Student is left with a
 * participant that stopped mid-sentence.
 *
 * This is a plugin bug, not one this repository can fix in place, so the race
 * is recognised by shape and absorbed. The match is deliberately narrow — this
 * one message, thrown from this one plugin — because a broad
 * `uncaughtException` handler that keeps the worker alive through genuinely
 * unknown state is worse than the crash it replaces.
 */
const TTS_QUEUE_CLOSED_MESSAGE = 'Queue is closed';
const FISH_AUDIO_TTS_FRAME = '@livekit/agents-plugin-fishaudio';

export function isInterruptedTtsQueueRace(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if (error.message !== TTS_QUEUE_CLOSED_MESSAGE) return false;
  return error.stack?.includes(FISH_AUDIO_TTS_FRAME) ?? false;
}

/**
 * Absorb the post-interrupt race and let every other uncaught exception keep
 * Node's own behaviour: log it and exit non-zero, so a worker in unknown state
 * is replaced rather than left serving Rehearsals.
 */
export function installUncaughtExceptionGuard(): void {
  process.on('uncaughtException', (error) => {
    if (isInterruptedTtsQueueRace(error)) {
      console.warn(
        'discarded a Fish Audio audio frame that arrived after an interruption closed the speech queue',
      );
      return;
    }
    console.error('uncaught exception in the live agent worker', error);
    process.exit(1);
  });
}
