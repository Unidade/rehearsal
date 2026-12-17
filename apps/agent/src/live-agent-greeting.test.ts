import { EventEmitter } from 'node:events';
import { LIVE_AGENT_STUDENT_PLAYBACK_TOPIC } from '@rehearsal/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  listenForLiveAgentStudentPlayback,
  speakLiveAgentGreetingOnceStudentCanHear,
} from './live-agent-greeting.ts';

function deferred() {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

type PlaybackHandler = (
  reader: { readAll: () => Promise<string> },
  participantInfo: { identity: string },
) => void;

class FakeGreetingRoom extends EventEmitter {
  readonly handlers = new Map<string, PlaybackHandler>();
  registerTextStreamHandler(topic: string, handler: PlaybackHandler) {
    this.handlers.set(topic, handler);
  }
  sendPlayback(identity: string) {
    this.handlers.get(LIVE_AGENT_STUDENT_PLAYBACK_TOPIC)?.(
      { readAll: async () => 'ready' },
      { identity },
    );
  }
}

describe('speakLiveAgentGreetingOnceStudentCanHear', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('speaks only after the Student joins and reports playing the Agent audio', async () => {
    const studentJoined = deferred();
    const studentPlayback = deferred();
    const speakGreeting = vi.fn();
    const greeting = speakLiveAgentGreetingOnceStudentCanHear({
      waitForStudentParticipant: () => studentJoined.promise,
      waitForStudentPlayback: () => studentPlayback.promise,
      playbackWaitMs: 10_000,
      speakGreeting,
    });

    studentJoined.resolve();
    await vi.waitFor(() => Promise.resolve());
    expect(speakGreeting).not.toHaveBeenCalled();

    studentPlayback.resolve();
    await expect(greeting).resolves.toEqual({ spoken: true, studentPlaybackConfirmed: true });
    expect(speakGreeting).toHaveBeenCalledOnce();
  });

  it('speaks once the bound passes when the browser never reports playback', async () => {
    vi.useFakeTimers();
    const speakGreeting = vi.fn();
    const greeting = speakLiveAgentGreetingOnceStudentCanHear({
      waitForStudentParticipant: async () => undefined,
      waitForStudentPlayback: () => new Promise<void>(() => {}),
      playbackWaitMs: 10_000,
      speakGreeting,
    });

    await vi.advanceTimersByTimeAsync(9_999);
    expect(speakGreeting).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await expect(greeting).resolves.toEqual({ spoken: true, studentPlaybackConfirmed: false });
    expect(speakGreeting).toHaveBeenCalledOnce();
  });

  it('skips the greeting when the room closes before the Student joins', async () => {
    const speakGreeting = vi.fn();
    await expect(
      speakLiveAgentGreetingOnceStudentCanHear({
        waitForStudentParticipant: () =>
          Promise.reject(new Error('Room disconnected while waiting for participant')),
        waitForStudentPlayback: () => new Promise<void>(() => {}),
        playbackWaitMs: 10_000,
        speakGreeting,
      }),
    ).resolves.toEqual({ spoken: false });
    expect(speakGreeting).not.toHaveBeenCalled();
  });

  it('skips the greeting when the room closes while waiting for playback', async () => {
    vi.useFakeTimers();
    const speakGreeting = vi.fn();
    const greeting = speakLiveAgentGreetingOnceStudentCanHear({
      waitForStudentParticipant: async () => undefined,
      waitForStudentPlayback: () => Promise.reject(new Error('room disconnected')),
      playbackWaitMs: 10_000,
      speakGreeting,
    });

    await expect(greeting).resolves.toEqual({ spoken: false });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(speakGreeting).not.toHaveBeenCalled();
  });
});

describe('listenForLiveAgentStudentPlayback', () => {
  it('resolves on the expected Student’s playback report only', async () => {
    const room = new FakeGreetingRoom();
    let settled = false;
    const playback = listenForLiveAgentStudentPlayback(room, 'student').then(() => {
      settled = true;
    });

    room.sendPlayback('someone-else');
    await Promise.resolve();
    expect(settled).toBe(false);

    room.sendPlayback('student');
    await playback;
    expect(settled).toBe(true);
  });

  it('rejects when the room disconnects first, without an unhandled rejection', async () => {
    const room = new FakeGreetingRoom();
    const playback = listenForLiveAgentStudentPlayback(room, 'student');
    room.emit('disconnected');
    await expect(playback).rejects.toThrow();
  });
});
