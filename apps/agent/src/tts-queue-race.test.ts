import { describe, expect, it } from 'vitest';
import { isInterruptedTtsQueueRace } from './tts-queue-race.ts';

function queueClosedFrom(frame: string): Error {
  const error = new Error('Queue is closed');
  error.stack = [
    'Error: Queue is closed',
    '    at AsyncIterableQueue.put (/app/node_modules/@livekit/agents/dist/utils.js:217:13)',
    `    at WebSocket.onMessage (/app/node_modules/${frame}/dist/tts.js:425:26)`,
    '    at WebSocket.emit (node:events:509:28)',
  ].join('\n');
  return error;
}

describe('isInterruptedTtsQueueRace', () => {
  it('recognises an audio frame delivered after an interruption closed the queue', () => {
    expect(isInterruptedTtsQueueRace(queueClosedFrom('@livekit/agents-plugin-fishaudio'))).toBe(true);
  });

  /**
   * The same message from anywhere else means a queue was closed while
   * something other than discardable audio was still being written, and that
   * is not safe to absorb.
   */
  it('does not absorb the same message thrown from another plugin', () => {
    expect(isInterruptedTtsQueueRace(queueClosedFrom('@livekit/agents-plugin-deepgram'))).toBe(false);
  });

  it('does not absorb an unrelated error raised by the TTS plugin', () => {
    const error = new Error('Fish Audio websocket failed: Unexpected server response: 402');
    error.stack = 'Error\n    at /app/node_modules/@livekit/agents-plugin-fishaudio/dist/tts.js:1:1';
    expect(isInterruptedTtsQueueRace(error)).toBe(false);
  });

  it('does not absorb a stackless or non-Error throw', () => {
    const stackless = new Error('Queue is closed');
    stackless.stack = undefined;
    expect(isInterruptedTtsQueueRace(stackless)).toBe(false);
    expect(isInterruptedTtsQueueRace('Queue is closed')).toBe(false);
    expect(isInterruptedTtsQueueRace(undefined)).toBe(false);
  });
});
