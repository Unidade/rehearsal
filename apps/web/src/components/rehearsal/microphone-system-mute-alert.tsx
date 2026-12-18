import { MicOff } from "lucide-react";
import type { RehearsalBootPhase } from "@/hooks/useRehearsalBoot";
import { useRehearsalMicrophoneSystemMute } from "@/hooks/useRehearsalMicrophoneSystemMute";
import {
	isRehearsalMicrophoneSystemMuteHintVisible,
	REHEARSAL_MICROPHONE_SYSTEM_MUTE_HINT,
} from "@/lib/rehearsal-microphone-system-mute";
import { cn } from "@/lib/utils";
import { useAudioStore } from "@/stores/audio-store";
import {
	RehearsalConversationBanner,
	type RehearsalConversationProblemPlacement,
} from "./conversation-banner";

const DOCK_BUBBLE =
	"rounded-2xl border border-destructive/40 bg-background/85 px-3 py-1 text-center text-destructive backdrop-blur-sm max-lg:hidden";

const BUBBLE_SIZE = {
	dock: "max-w-xs text-[11px] leading-4",
	card: "max-w-56 text-[10px] leading-3.5",
} as const;

/**
 * Says the system (a hardware switch, another app, a call) silenced the
 * published microphone while the mute button still reads "on".
 */
export function RehearsalMicrophoneSystemMuteAlert({
	phase,
	placement,
}: {
	phase: RehearsalBootPhase;
	placement: RehearsalConversationProblemPlacement;
}) {
	const isUserMuted = useAudioStore((s) => s.isMuted);
	const microphoneTrack = useAudioStore((s) => s.microphoneTrack);
	const isSystemMuted = useRehearsalMicrophoneSystemMute(microphoneTrack);
	if (
		!isRehearsalMicrophoneSystemMuteHintVisible({
			phase,
			isUserMuted,
			isSystemMuted,
		})
	)
		return null;

	return placement === "banner" ? (
		<RehearsalConversationBanner icon={MicOff}>
			{REHEARSAL_MICROPHONE_SYSTEM_MUTE_HINT}
		</RehearsalConversationBanner>
	) : (
		<p role="alert" className={cn(DOCK_BUBBLE, BUBBLE_SIZE[placement])}>
			{REHEARSAL_MICROPHONE_SYSTEM_MUTE_HINT}
		</p>
	);
}
