import { MicOff } from "lucide-react";
import type { RehearsalBootPhase } from "@/hooks/useRehearsalBoot";
import { useRehearsalMicrophoneSystemMute } from "@/hooks/useRehearsalMicrophoneSystemMute";
import {
	isRehearsalMicrophoneSystemMuteHintVisible,
	REHEARSAL_MICROPHONE_SYSTEM_MUTE_HINT,
} from "@/lib/rehearsal-microphone-system-mute";
import { cn } from "@/lib/utils";
import { useAudioStore } from "@/stores/audio-store";

const DOCK_BUBBLE =
	"rounded-2xl border border-destructive/40 bg-background/85 px-3 py-1 text-center text-destructive backdrop-blur-sm max-lg:hidden";

/**
 * Below `lg` the stage has no room: the message would cover the Stakeholder's
 * face, and the live card would clip it. The banner under the header replaces
 * both bubbles there. CSS picks one, so assistive technology never gets two.
 */
const PLACEMENT = {
	dock: cn(DOCK_BUBBLE, "max-w-xs text-[11px] leading-4"),
	card: cn(DOCK_BUBBLE, "max-w-56 text-[10px] leading-3.5"),
	banner:
		"flex shrink-0 gap-2.5 border-b border-destructive/30 bg-destructive/10 px-4 py-2.5 text-sm leading-5 lg:hidden",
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
	placement: keyof typeof PLACEMENT;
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

	return (
		<p role="alert" className={PLACEMENT[placement]}>
			{placement === "banner" ? (
				<MicOff
					className="mt-0.5 size-4 shrink-0 text-destructive"
					aria-hidden
				/>
			) : null}
			{REHEARSAL_MICROPHONE_SYSTEM_MUTE_HINT}
		</p>
	);
}
