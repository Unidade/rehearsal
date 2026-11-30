import { describe, expect, it, vi } from 'vitest';
import { speakLiveAgentGreetingOnceStudentJoins } from './live-agent-greeting.ts';

function deferred() {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

describe('speakLiveAgentGreetingOnceStudentJoins', () => {
  it('waits for the Student to join before speaking the greeting', async () => {
    const studentJoined = deferred();
    const speakGreeting = vi.fn();
    const greeting = speakLiveAgentGreetingOnceStudentJoins({
      waitForStudentParticipant: () => studentJoined.promise,
      speakGreeting,
    });

    await Promise.resolve();
    expect(speakGreeting).not.toHaveBeenCalled();

    studentJoined.resolve();
    await expect(greeting).resolves.toBe(true);
    expect(speakGreeting).toHaveBeenCalledOnce();
  });

  it('skips the greeting when the room closes before the Student joins', async () => {
    const speakGreeting = vi.fn();
    await expect(
      speakLiveAgentGreetingOnceStudentJoins({
        waitForStudentParticipant: () =>
          Promise.reject(new Error('Room disconnected while waiting for participant')),
        speakGreeting,
      }),
    ).resolves.toBe(false);
    expect(speakGreeting).not.toHaveBeenCalled();
  });
});
