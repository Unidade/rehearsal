import { useCallback, useEffect, useRef, useState } from "react";
import { isDebugAIModeClient } from "@/config/debug";
import {
	resumeAudioContexts,
	unlockRehearsalAudioContextsFromUserGesture,
} from "@/lib/browser-audio";
import {
	subscribeRehearsalOutputVolume,
	useAudioStore,
} from "@/stores/audio-store";
import { useChatStore } from "@/stores/chat-store";
import { registerStudentActiveTabRuntimeRelease } from "@/lib/student-active-tab-runtime";
import { LiveAgentConversationRuntime } from "./realtime-audio/live-agent-conversation-runtime";
import { useMockAudio as useDevelopmentMockAudio } from "./use-mock-audio";

// Production builds fold `import.meta.env.DEV` to false, so the mock driver and
// its sample audio list never reach the shipped bundle.
const useMockAudio: typeof useDevelopmentMockAudio = import.meta.env.DEV
	? useDevelopmentMockAudio
	: () => {};

/**
 * useRealtimeAudio
 *
 * Orquestra o áudio da Rehearsal em torno da sessão LiveKit: gesto inicial,
 * mute, envio de texto e ciclo de vida da conexão. O Agent cuida de
 * reconhecimento de fala, turnos, interrupção, TTS e persistência.
 */
export function useRealtimeAudio(
	rehearsalId: string,
	enabled: boolean,
	isVoiceEnabled: boolean,
) {
	const isMuted = useAudioStore((s) => s.isMuted);
	const isDebugMode = isDebugAIModeClient();
	const debugEnabled = enabled && isDebugMode;
	const liveEnabled = enabled && !isDebugMode;

	const rehearsalIdRef = useRef(rehearsalId);
	const isVoiceEnabledRef = useRef(isVoiceEnabled);
	const isEngineOfflineRef = useRef(false);

	useEffect(() => {
		rehearsalIdRef.current = rehearsalId;
	}, [rehearsalId]);

	useEffect(() => {
		isVoiceEnabledRef.current = isVoiceEnabled;
	}, [isVoiceEnabled]);

	// ── User gestures: mic permission AND autoplay unlock ──
	// Create the shared context inside the gesture before resuming it. The Start
	// click can happen before the live Room exists, so creating the context later
	// in `connect()` misses the gesture and can lose the opening line. Keep the
	// listeners for the route lifetime so a browser that suspends audio again can
	// recover on the next interaction.
	useEffect(() => {
		const events = ["click", "touchstart", "keydown"] as const;

		const handleInteraction = () => {
			const state = useAudioStore.getState();
			if (!state.hasUserInteracted) {
				state.setHasUserInteracted();
			}
			void unlockRehearsalAudioContextsFromUserGesture().catch((error) => {
				console.error("[Audio] User gesture could not unlock playback:", error);
			});
		};

		events.forEach((e) => {
			window.addEventListener(e, handleInteraction);
		});
		return () => {
			events.forEach((e) => {
				window.removeEventListener(e, handleInteraction);
			});
		};
	}, []);

	const [conversation] = useState(
		() =>
			new LiveAgentConversationRuntime({
				getRehearsalId: () => rehearsalIdRef.current,
				isVoiceEnabled: () => isVoiceEnabledRef.current,
			}),
	);

	// Tab handoff must stop capture synchronously, before ownership moves.
	useEffect(
		() => registerStudentActiveTabRuntimeRelease(conversation.release),
		[conversation],
	);

	// There is no <audio> element to wait for any more — the SDK owns playback —
	// so the boot machine's player-readiness gate is satisfied up front.
	useEffect(() => {
		useAudioStore.getState().setAudioPlayerReady(true);
		return () => {
			useAudioStore.getState().setAudioPlayerReady(false);
		};
	}, []);

	const toggleMuteFn = useCallback(() => {
		if (useChatStore.getState().isInteractionLocked) return;
		// There is no microphone to toggle in a text-only Room.
		if (!isVoiceEnabledRef.current) return;
		const nextMuted = !useAudioStore.getState().isMuted;
		useAudioStore.getState().setMuted(nextMuted);
		conversation.setMicMuted(nextMuted);
		if (nextMuted) useAudioStore.getState().setUserSpeaking(false);
	}, [conversation]);

	const sendTextMessageFn = useCallback(
		async (text: string, clientMessageId: string) => {
			if (useChatStore.getState().isInteractionLocked) {
				return {
					ok: false as const,
					message: "A conversa com a Stakeholder está encerrada.",
				};
			}
			return conversation.sendTextMessage(text, clientMessageId);
		},
		[conversation],
	);

	useEffect(() => {
		useAudioStore.getState().setToggleMute(toggleMuteFn);
		useAudioStore.getState().setSendTextMessage(sendTextMessageFn);
	}, [sendTextMessageFn, toggleMuteFn]);

	// Volume is a store preference; the SDK holds the gain node. Playback
	// opens with the current volume, so only later changes are applied here.
	useEffect(() => {
		return subscribeRehearsalOutputVolume(conversation.setOutputVolume);
	}, [conversation]);

	useEffect(() => {
		if (isDebugMode || isEngineOfflineRef.current) {
			console.log(
				isDebugMode
					? "[Audio] Debug AI mode is ENABLED - skipping the live agent rehearsal"
					: "[Audio] Live agent offline override is ENABLED - disconnecting",
			);
			conversation.disconnect();
			return;
		}

		if (enabled) {
			void conversation.connect();
		} else {
			conversation.disconnect();
		}

		return () => {
			conversation.disconnect();
		};
	}, [conversation, enabled, isDebugMode]);

	// Mute survives reconnection: a fresh session publishes the microphone
	// enabled, so the preference has to be reapplied.
	useEffect(() => {
		if (!isVoiceEnabled) return;
		conversation.setMicMuted(isMuted);
	}, [conversation, isMuted, isVoiceEnabled]);

	// This command is caused by a debug-menu click, so it runs in that event's
	// call stack instead of waiting for a state render followed by an Effect.
	// The ref prevents lifecycle/visibility synchronization from reconnecting
	// behind the explicit offline override.
	const setEngineOffline = useCallback(
		(offline: boolean) => {
			if (isEngineOfflineRef.current === offline) return;
			isEngineOfflineRef.current = offline;
			useAudioStore.getState().setEngineOffline(offline);

			if (offline) {
				conversation.disconnect();
				return;
			}
			if (enabled && !isDebugMode) {
				void conversation.connect();
			}
		},
		[conversation, enabled, isDebugMode],
	);

	const retryLiveAgentAttachment = useCallback(() => {
		if (!enabled || isDebugMode || isEngineOfflineRef.current) return;
		conversation.retryWithReplacementAttempt();
	}, [conversation, enabled, isDebugMode]);

	// Returning to a backgrounded tab: mobile browsers suspend audio graphs and
	// may have dropped the rehearsal while hidden. Resume the contexts, and
	// rebuild the conversation if it did not survive.
	useEffect(() => {
		if (!liveEnabled) return;

		const handleVisibilityChange = () => {
			if (document.visibilityState !== "visible") return;
			void resumeAudioContexts();
			if (isEngineOfflineRef.current) return;
			if (!conversation.isConnected()) {
				conversation.scheduleReconnect("aba retomada");
			}
		};

		document.addEventListener("visibilitychange", handleVisibilityChange);
		return () => {
			document.removeEventListener("visibilitychange", handleVisibilityChange);
		};
	}, [conversation, liveEnabled]);

	useMockAudio(rehearsalId, debugEnabled);

	useEffect(() => {
		return () => {
			isEngineOfflineRef.current = false;
			useAudioStore.getState().setEngineOffline(false);
		};
	}, []);

	return { setEngineOffline, retryLiveAgentAttachment };
}
