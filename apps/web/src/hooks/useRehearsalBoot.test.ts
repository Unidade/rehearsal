import { describe, expect, test } from "vitest";
import { selectBootPhase } from "./rehearsal-boot-machine";

describe("selectBootPhase", () => {
	const readyAssets = {
		readOnlyReason: null,
		isWorkspaceReady: true,
		isAudioLocked: true,
		isSessionStartRequested: true,
		sessionStartError: null,
		assetError: null,
		isAvatarReady: true,
		isAudioPlayerReady: true,
		hasUserInteracted: true,
		liveAgentConnection: { status: "idle" } as const,
	};

	test("keeps a requested Ready Rehearsal in asset loading before the server clock starts", () => {
		expect(
			selectBootPhase({
				readOnlyReason: null,
				isWorkspaceReady: true,
				isAudioLocked: true,
				isSessionStartRequested: true,
				sessionStartError: null,
				assetError: null,
				isAvatarReady: false,
				isAudioPlayerReady: true,
				hasUserInteracted: true,
				liveAgentConnection: { status: "idle" },
			}),
		).toBe("loading-assets");
	});

	test("opens the server start-command gate only after every asset is ready", () => {
		expect(selectBootPhase(readyAssets)).toBe("starting-session");
	});

	/**
	 * Completing locks Stakeholder conversation but leaves the Rehearsal open
	 * for Activity Responses. Reporting that as a boot phase used to cover the
	 * stage with a loading overlay that nothing could ever clear.
	 */
	test("shows a closed conversation rather than an endless boot", () => {
		expect(
			selectBootPhase({
				...readyAssets,
				isSessionStartRequested: false,
			}),
		).toBe("conversation-closed");
	});

	test("does not report live until the Agent participant reports its SDK state", () => {
		expect(
			selectBootPhase({
				...readyAssets,
				isAudioLocked: false,
				liveAgentConnection: { status: "connecting" },
			}),
		).toBe("connecting");
		expect(
			selectBootPhase({
				...readyAssets,
				isAudioLocked: false,
				liveAgentConnection: { status: "connected" },
			}),
		).toBe("live");
	});
});
