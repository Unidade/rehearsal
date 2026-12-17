/**
 * Puts transcript turns in conversation order before they are persisted.
 *
 * The SDK reports a Stakeholder reply only when it stops speaking, stamped
 * with the moment it started (`createdAt`), while a Student turn is reported
 * as soon as it arrives. A question typed during a reply would therefore be
 * stored before the reply it followed, and the API's append-only sequence
 * cannot be corrected afterwards. Turns reported while the Stakeholder speaks
 * are held and released in `createdAt` order once it stops, which is the order
 * the SDK's own chat history uses.
 */
export function createLiveAgentTranscriptTurnOrder<Turn extends { createdAt: number }>(
  persistConversationTurn: (turn: Turn) => void,
) {
  let stakeholderSpeaking = false;
  let draining = false;
  const heldConversationTurns: Turn[] = [];

  const releaseHeldConversationTurns = () => {
    // Array sort is stable, so turns stamped alike keep their arrival order.
    const releasedTurns = heldConversationTurns
      .splice(0)
      .sort((first, second) => first.createdAt - second.createdAt);
    for (const turn of releasedTurns) persistConversationTurn(turn);
  };

  return {
    recordConversationTurn(turn: Turn) {
      if (!draining && stakeholderSpeaking) heldConversationTurns.push(turn);
      else persistConversationTurn(turn);
    },
    recordStakeholderSpeakingState(speaking: boolean) {
      stakeholderSpeaking = speaking;
      if (!speaking) releaseHeldConversationTurns();
    },
    // Shutdown may still deliver a final item without a matching speaking-state change.
    beginDrain() {
      draining = true;
      releaseHeldConversationTurns();
    },
  };
}
