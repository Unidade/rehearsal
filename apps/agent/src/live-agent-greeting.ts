import { LIVE_AGENT_STUDENT_PLAYBACK_TOPIC } from '@rehearsal/shared';

/**
 * How long the opening line waits, after the Student joins, for the browser to
 * report that it plays the Agent's audio. A browser that never reports still
 * gets the greeting once this passes.
 */
export const LIVE_AGENT_GREETING_PLAYBACK_WAIT_MS = 10_000;

export type LiveAgentGreetingOutcome =
  { spoken: false } | { spoken: true; studentPlaybackConfirmed: boolean };

/** The part of a LiveKit room the playback report needs. */
export type LiveAgentGreetingRoom = {
  registerTextStreamHandler(
    topic: string,
    handler: (
      reader: { readAll: () => Promise<string> },
      participantInfo: { identity: string },
    ) => void,
  ): void;
  once(event: 'disconnected', listener: () => void): unknown;
};

/**
 * Resolves when the Student's browser reports playing the Agent's audio, and
 * rejects if the room disconnects first. Register it before the Agent
 * publishes audio, since the browser reports once per subscribed track.
 */
export function listenForLiveAgentStudentPlayback(
  room: LiveAgentGreetingRoom,
  studentIdentity: string,
): Promise<void> {
  const playback = new Promise<void>((resolve, reject) => {
    room.registerTextStreamHandler(LIVE_AGENT_STUDENT_PLAYBACK_TOPIC, (reader, { identity }) => {
      void reader.readAll().catch(() => {});
      if (identity === studentIdentity) resolve();
    });
    room.once('disconnected', () => reject(new Error('room disconnected before playback')));
  });
  // A reconnecting Agent never greets, so nothing may await this.
  playback.catch(() => {});
  return playback;
}

/**
 * Speaks the Stakeholder's opening line once the Student can hear it.
 *
 * The API dispatches the Agent before the browser joins. LiveKit delivers a
 * text stream only to participants present when it opens, so the greeting
 * waits for the Student to join. Joining is not hearing: a browser busy loading
 * the scene can attach the Agent's track seconds later, and audio sent before
 * then is lost. The greeting also waits, within a bound, for the browser's
 * playback report.
 */
export async function speakLiveAgentGreetingOnceStudentCanHear({
  waitForStudentParticipant,
  waitForStudentPlayback,
  playbackWaitMs,
  speakGreeting,
}: {
  waitForStudentParticipant: () => Promise<unknown>;
  waitForStudentPlayback: () => Promise<void>;
  playbackWaitMs: number;
  speakGreeting: () => void;
}): Promise<LiveAgentGreetingOutcome> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let studentPlaybackConfirmed: boolean;
  try {
    await waitForStudentParticipant();
    const bound = new Promise<false>((resolve) => {
      timer = setTimeout(() => resolve(false), playbackWaitMs);
    });
    studentPlaybackConfirmed = await Promise.race([
      waitForStudentPlayback().then(() => true),
      bound,
    ]);
  } catch {
    // The room closed first: there is no one to greet.
    return { spoken: false };
  } finally {
    clearTimeout(timer);
  }
  speakGreeting();
  return { spoken: true, studentPlaybackConfirmed };
}
