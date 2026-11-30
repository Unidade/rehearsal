/**
 * Speaks the Stakeholder's opening line only once the Student is in the room.
 *
 * The API dispatches the Agent before the browser joins, and the Agent is
 * ready first. LiveKit delivers a text stream only to participants present when
 * it opens, so a greeting spoken earlier reaches the Student's speakers late and
 * never reaches their transcript. The browser registers its transcript handler
 * before it connects, so a Student who has joined receives the whole greeting.
 *
 * Resolves whether the greeting was spoken: a room that closes before the
 * Student joins has no one to greet.
 */
export async function speakLiveAgentGreetingOnceStudentJoins({
  waitForStudentParticipant,
  speakGreeting,
}: {
  waitForStudentParticipant: () => Promise<unknown>;
  speakGreeting: () => void;
}): Promise<boolean> {
  try {
    await waitForStudentParticipant();
  } catch {
    return false;
  }
  speakGreeting();
  return true;
}
