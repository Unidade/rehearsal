import { ParticipantKind, type RemoteParticipant } from "livekit-client";
import { describe, expect, it } from "vitest";
import { hasConnectedLiveAgentParticipant } from "./live-agent-participant-readiness";

function participantOfKind(kind: ParticipantKind) {
	return { kind } as Pick<RemoteParticipant, "kind">;
}

describe("hasConnectedLiveAgentParticipant", () => {
	it("treats an idle Agent without lk.agent.state as connected", () => {
		expect(
			hasConnectedLiveAgentParticipant([
				participantOfKind(ParticipantKind.AGENT),
			]),
		).toBe(true);
	});

	it("keeps waiting while only ordinary participants are present", () => {
		expect(
			hasConnectedLiveAgentParticipant([
				participantOfKind(ParticipantKind.STANDARD),
			]),
		).toBe(false);
	});
});
