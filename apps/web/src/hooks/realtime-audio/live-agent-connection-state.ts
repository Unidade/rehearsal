import type { LiveAgentFailure } from "@rehearsal/shared";

/** A LiveAgent connection has exactly one representable state at a time. */
export type LiveAgentConnectionState =
	| { status: "idle" }
	| { status: "connecting" }
	| { status: "connected" }
	| { status: "reconnecting" }
	| { status: "failed"; failure: LiveAgentFailure };

export const LIVE_AGENT_IDLE_CONNECTION_STATE: LiveAgentConnectionState = {
	status: "idle",
};
