import { ParticipantKind, type RemoteParticipant } from "livekit-client";

/**
 * A dispatched Agent participant is ready enough to keep the LiveKit room.
 *
 * `lk.agent.state` describes turn activity, not connection readiness. An idle
 * Agent may legitimately have no such attribute yet, especially when a resumed
 * Rehearsal has no opening message to speak.
 */
export function hasConnectedLiveAgentParticipant(
	participants: Iterable<Pick<RemoteParticipant, "kind">>,
): boolean {
	return [...participants].some(
		(participant) => participant.kind === ParticipantKind.AGENT,
	);
}
