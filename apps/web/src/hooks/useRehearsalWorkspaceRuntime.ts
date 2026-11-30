import { REHEARSAL_INITIAL_INTERACTION_MODE } from "@rehearsal/shared";
import { useRouter } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
	startRehearsal,
	type RehearsalWorkspaceSnapshot,
} from "@/api/rehearsals";
import { preloadRehearsalAssets } from "@/lib/rehearsal-assets";
import { submitRehearsalStartRequest } from "@/lib/rehearsal-start-request";
import { useAudioStore } from "@/stores/audio-store";
import { useAvatarStore } from "@/stores/avatar-store";
import { useChatStore } from "@/stores/chat-store";
import { useRealtimeAudio } from "./useRealtimeAudio";
import { useRehearsalBoot } from "./useRehearsalBoot";
import { useRehearsalLiveInvalidation } from "./useRehearsalLiveInvalidation";

/** Owned by a workspace keyed by Rehearsal id; invalidations preserve its runtime. */
export function useRehearsalWorkspaceRuntime(
	rehearsal: RehearsalWorkspaceSnapshot,
) {
	const router = useRouter();
	const [isStartRequested, setIsStartRequested] = useState(false);
	const [startError, setStartError] = useState<string | null>(null);
	const hasSubmittedStartRequest = useRef(false);
	const isMounted = useRef(false);
	const { rehearsalId, messages, onboarding, readOnlyReason, workspace } =
		rehearsal;
	const { interactionAccess, clock } = onboarding;
	const startAllowed = interactionAccess?.rehearsalStartAllowed === true;
	const isStartPending = isStartRequested && startAllowed;
	const isVoiceEnabled = onboarding.deviceReadiness.voiceAvailable;

	useRehearsalLiveInvalidation(rehearsalId);

	useEffect(() => {
		isMounted.current = true;
		return () => {
			isMounted.current = false;
			useChatStore.getState().reset();
			useAvatarStore.getState().reset();
		};
	}, []);

	useEffect(() => {
		useChatStore.getState().applyRehearsalInteractionSnapshot({
			clock,
			interactionAccess,
			readOnlyReason,
			workspace: { rehearsalId, messages },
		});
	}, [clock, interactionAccess, readOnlyReason, rehearsalId, messages]);

	// The visual store owns fallback URLs. Only changed URLs warm the asset cache.
	const modelPath = workspace.avatar?.modelPath ?? "";
	const backgroundImage = workspace.configuration?.backgroundImagePath ?? "";
	useEffect(() => {
		useAvatarStore.getState().setAvatarVisual(modelPath, backgroundImage);
		const visual = useAvatarStore.getState();
		preloadRehearsalAssets(visual.modelPath, visual.backgroundImage);
	}, [modelPath, backgroundImage]);

	const boot = useRehearsalBoot(
		isVoiceEnabled,
		startAllowed ? startError : null,
		isStartPending,
	);
	const audioControls = useRealtimeAudio(
		rehearsalId,
		boot.isAudioEnabled,
		isVoiceEnabled,
	);

	// Asset readiness is external to React. Start waits here rather than starting
	// the server clock in the click handler before the Student can see the scene.
	useEffect(() => {
		if (!isStartPending || startError || boot.phase !== "starting-session")
			return;
		if (hasSubmittedStartRequest.current) return;
		hasSubmittedStartRequest.current = true;
		void submitRehearsalStartRequest({
			startRehearsal: () =>
				startRehearsal(rehearsalId, {
					initialInteractionMode: isVoiceEnabled
						? REHEARSAL_INITIAL_INTERACTION_MODE.VOICE
						: REHEARSAL_INITIAL_INTERACTION_MODE.TEXT,
					expectedLifecycleVersion: clock.lifecycleVersion,
				}),
			refreshRehearsalSnapshot: () =>
				isMounted.current ? router.invalidate() : Promise.resolve(),
			reloadRehearsalPage: () => {
				if (isMounted.current) window.location.reload();
			},
		}).then((error) => {
			if (isMounted.current) setStartError(error);
			if (error !== null) hasSubmittedStartRequest.current = false;
		});
	}, [
		boot.phase,
		isStartPending,
		startError,
		rehearsalId,
		isVoiceEnabled,
		clock.lifecycleVersion,
		router,
	]);

	const requestRehearsalStart = useCallback(async () => {
		setStartError(null);
		setIsStartRequested(true);
	}, []);
	const retryRehearsalRuntime = useCallback(() => {
		useAvatarStore.getState().setAssetError(null);
		useAudioStore.getState().setLiveAgentConnection({ status: "idle" });
		setStartError(null);
		audioControls.retryLiveAgentAttachment();
	}, [audioControls.retryLiveAgentAttachment]);

	return {
		boot,
		audioControls,
		isOnboardingVisible: startAllowed && !isStartRequested,
		requestRehearsalStart,
		retryRehearsalRuntime,
	};
}
