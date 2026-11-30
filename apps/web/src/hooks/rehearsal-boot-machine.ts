import type { RehearsalReadOnlyReason } from "@rehearsal/shared";
import type { LiveAgentConnectionState } from "./realtime-audio/live-agent-connection-state";

export type RehearsalBootPhase =
	| "bootstrapping"
	| "loading-assets"
	| "starting-session"
	| "session-error"
	| "awaiting-gesture"
	| "connecting"
	| "live"
	| "interrupted"
	| "conversation-closed"
	| "asset-error"
	| "audio-error"
	| "read-only";

export interface RehearsalBootInputs {
	readOnlyReason: RehearsalReadOnlyReason;
	isWorkspaceReady: boolean;
	isAudioLocked: boolean;
	isSessionStartRequested: boolean;
	sessionStartError: string | null;
	assetError: string | null;
	isAvatarReady: boolean;
	isAudioPlayerReady: boolean;
	hasUserInteracted: boolean;
	liveAgentConnection: LiveAgentConnectionState;
}

/** Ordered by precedence: terminal states first, then the happy-path sequence. */
export function selectBootPhase(
	input: RehearsalBootInputs,
): RehearsalBootPhase {
	if (input.readOnlyReason) return "read-only";
	if (!input.isWorkspaceReady) return "bootstrapping";
	if (input.assetError) return "asset-error";
	if (!input.isAvatarReady || !input.isAudioPlayerReady)
		return "loading-assets";
	if (input.sessionStartError) return "session-error";
	// Audio locked is an authorization answer from the lifecycle, not a loading
	// step. Only the Student's explicit Start is still a wait.
	if (input.isAudioLocked) {
		if (input.isSessionStartRequested) return "starting-session";
		return "conversation-closed";
	}
	if (!input.hasUserInteracted) return "awaiting-gesture";
	switch (input.liveAgentConnection.status) {
		case "failed":
			return "audio-error";
		case "reconnecting":
			return "interrupted";
		case "connected":
			return "live";
		case "idle":
		case "connecting":
			return "connecting";
	}
}
