import { create } from "zustand";
import type { RehearsalLiveTypedMessageSendResult } from "@/lib/rehearsal-typed-message";
import {
	LIVE_AGENT_IDLE_CONNECTION_STATE,
	type LiveAgentConnectionState,
} from "@/hooks/realtime-audio/live-agent-connection-state";

// ─── Store ─────────────────────────────────────────────────────────────

interface AudioStore {
	// ── State ──
	liveAgentConnection: LiveAgentConnectionState;
	isMicReady: boolean;
	/** Borrowed from LiveKit. Only the runtime may stop it. */
	microphoneTrack: MediaStreamTrack | null;
	isAudioPlayerReady: boolean;
	hasUserInteracted: boolean;
	isMuted: boolean;
	isUserSpeaking: boolean;
	isLeiaSpeaking: boolean;
	isLeiaGenerating: boolean;
	/** Development-only override that keeps the live agent session closed. */
	isEngineOffline: boolean;
	outputVolume: number;
	outputVolumeBeforeMute: number;
	/**
	 * Capture stream, only in debug/mock mode. Live Rehearsals have none: the
	 * LiveKit room owns the microphone publication.
	 */
	userMediaStream: MediaStream | null;
	/**
	 * Capture device the Student picked, or null to follow the browser default.
	 * Survives `reset()` and reloads: it is a preference about hardware, not
	 * rehearsal state, and re-picking it on every Rehearsal would be the bug.
	 */
	preferredMicDeviceId: string | null;

	// ── Imperative actions (set by useRealtimeAudio once the rehearsal is up) ──
	toggleMute: () => void;
	/** Sends a typed message over the live session; the result is LiveKit's, not persistence. */
	sendTextMessage: (
		text: string,
		clientMessageId: string,
	) => Promise<RehearsalLiveTypedMessageSendResult>;

	// ── State setters (used by the hook) ──
	setLiveAgentConnection: (state: LiveAgentConnectionState) => void;
	setMicReady: (v: boolean) => void;
	setAudioPlayerReady: (v: boolean) => void;
	setHasUserInteracted: () => void;
	setMuted: (v: boolean) => void;
	setUserSpeaking: (v: boolean) => void;
	setLeiaSpeaking: (v: boolean) => void;
	setLeiaGenerating: (v: boolean) => void;
	setEngineOffline: (v: boolean) => void;
	setOutputVolume: (v: number) => void;
	toggleRehearsalOutputMute: () => void;
	setUserMediaStream: (stream: MediaStream | null) => void;
	setPreferredMicDeviceId: (deviceId: string | null) => void;
	setToggleMute: (fn: () => void) => void;
	setSendTextMessage: (fn: AudioStore["sendTextMessage"]) => void;
	resetReadiness: () => void;
	reset: () => void;
}

const noop = () => {};
const refuseTextWithoutLiveSession =
	async (): Promise<RehearsalLiveTypedMessageSendResult> => ({
		ok: false,
		message: "A conversa ao vivo ainda não está disponível.",
	});

const MIC_DEVICE_STORAGE_KEY = "rehearsal:mic-device-id";

/**
 * Storage access throws when the browser blocks site data, and in the Node
 * test suite, which has no window. The preference is a convenience, so either
 * way the browser default microphone is used.
 */
function readStoredMicDeviceId(): string | null {
	try {
		return window.localStorage.getItem(MIC_DEVICE_STORAGE_KEY);
	} catch {
		return null;
	}
}

function writeStoredMicDeviceId(deviceId: string | null): void {
	try {
		if (deviceId) {
			window.localStorage.setItem(MIC_DEVICE_STORAGE_KEY, deviceId);
		} else {
			window.localStorage.removeItem(MIC_DEVICE_STORAGE_KEY);
		}
	} catch {
		// Not persisted; the choice still applies to this page.
	}
}

const initialState = {
	liveAgentConnection: LIVE_AGENT_IDLE_CONNECTION_STATE,
	isMicReady: false,
	microphoneTrack: null as MediaStreamTrack | null,
	isAudioPlayerReady: false,
	hasUserInteracted: false,
	isMuted: false,
	isUserSpeaking: false,
	isLeiaSpeaking: false,
	isLeiaGenerating: false,
	isEngineOffline: false,
	outputVolume: 1,
	outputVolumeBeforeMute: 1,
	userMediaStream: null as MediaStream | null,
	preferredMicDeviceId: readStoredMicDeviceId(),
	toggleMute: noop,
	sendTextMessage: refuseTextWithoutLiveSession,
};

export const useAudioStore = create<AudioStore>((set) => ({
	...initialState,

	setLiveAgentConnection: (liveAgentConnection) => set({ liveAgentConnection }),
	setMicReady: (v) => set({ isMicReady: v }),
	setAudioPlayerReady: (v) => set({ isAudioPlayerReady: v }),
	setHasUserInteracted: () => set({ hasUserInteracted: true }),
	setMuted: (v) => set({ isMuted: v }),
	setUserSpeaking: (v) => set({ isUserSpeaking: v }),
	setLeiaSpeaking: (v) => set({ isLeiaSpeaking: v }),
	setLeiaGenerating: (v) => set({ isLeiaGenerating: v }),
	setEngineOffline: (v) => set({ isEngineOffline: v }),
	setOutputVolume: (v) =>
		set((state) => {
			const outputVolume = Math.max(0, Math.min(1, v));
			return {
				outputVolume,
				outputVolumeBeforeMute:
					outputVolume > 0 ? outputVolume : state.outputVolumeBeforeMute,
			};
		}),
	toggleRehearsalOutputMute: () =>
		set((state) => ({
			outputVolume: state.outputVolume > 0 ? 0 : state.outputVolumeBeforeMute,
			outputVolumeBeforeMute:
				state.outputVolume > 0
					? state.outputVolume
					: state.outputVolumeBeforeMute,
		})),
	setUserMediaStream: (stream) => set({ userMediaStream: stream }),
	setPreferredMicDeviceId: (deviceId) => {
		writeStoredMicDeviceId(deviceId);
		set({ preferredMicDeviceId: deviceId });
	},
	setToggleMute: (fn) => set({ toggleMute: fn }),
	setSendTextMessage: (fn) => set({ sendTextMessage: fn }),

	resetReadiness: () =>
		set((state) => ({
			liveAgentConnection:
				state.liveAgentConnection.status === "reconnecting"
					? state.liveAgentConnection
					: LIVE_AGENT_IDLE_CONNECTION_STATE,
			isMicReady: false,
			// O player já pode estar pronto; não derrubar esse readiness.
			isAudioPlayerReady: state.isAudioPlayerReady,
			isUserSpeaking: false,
			userMediaStream: null,
			microphoneTrack: null,
		})),

	reset: () =>
		set((state) => ({
			...initialState,
			preferredMicDeviceId: state.preferredMicDeviceId,
		})),
}));

/**
 * Calls `applyOutputVolume` only when the output volume changes. The store
 * publishes speaking and connection state many times per second; none of
 * those may touch the playback gain.
 */
export function subscribeRehearsalOutputVolume(
	applyOutputVolume: (volume: number) => void,
) {
	return useAudioStore.subscribe((state, previousState) => {
		if (state.outputVolume !== previousState.outputVolume) {
			applyOutputVolume(state.outputVolume);
		}
	});
}
