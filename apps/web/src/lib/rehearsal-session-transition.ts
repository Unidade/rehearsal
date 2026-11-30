import type { AnyRouter } from "@tanstack/react-router";
import { useAudioStore } from "@/stores/audio-store";
import { useAvatarStore } from "@/stores/avatar-store";
import { useChatStore } from "@/stores/chat-store";

/**
 * Sign-in and sign-out change who the page renders for. Loader data cached
 * for the previous actor — Rooms, Evidence, a workspace snapshot — and the
 * Rehearsal stores must not survive into the next one. The navigation that
 * follows re-runs the root session lookup.
 */
export function clearRehearsalSessionState(router: AnyRouter): void {
	useChatStore.getState().reset();
	useAvatarStore.getState().reset();
	useAudioStore.getState().reset();
	router.clearCache();
}
