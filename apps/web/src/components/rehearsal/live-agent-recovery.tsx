import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { RehearsalBootState } from "@/hooks/useRehearsalBoot";
import { cn } from "@/lib/utils";
import {
	RehearsalConversationBanner,
	type RehearsalConversationProblemPlacement,
} from "./conversation-banner";

/**
 * The explicit retry for a failed live conversation, in every placement: it
 * replaces the dead attempt in place, so no view leaves the Student reloading
 * the page to get the Stakeholder back. The click still reaches the window,
 * where it doubles as the gesture that resumes playback.
 */
export function RehearsalLiveAgentRecovery({
	boot,
	onRetry,
	placement,
}: {
	boot: RehearsalBootState;
	onRetry: () => void;
	placement: RehearsalConversationProblemPlacement;
}) {
	if (boot.phase !== "audio-error") return null;

	const message = boot.error ?? boot.description;
	if (placement === "banner") {
		return (
			<RehearsalConversationBanner
				icon={AlertTriangle}
				action={
					<Button size="sm" className="shrink-0" onClick={onRetry}>
						Tentar novamente
					</Button>
				}
			>
				{message}
			</RehearsalConversationBanner>
		);
	}

	const isCard = placement === "card";
	return (
		<div
			className={cn(
				"pointer-events-auto flex flex-col items-center max-lg:hidden",
				isCard ? "gap-1" : "gap-2",
			)}
		>
			<p
				role="alert"
				className={cn(
					"rounded-2xl bg-background/80 px-3 py-1 text-center text-muted-foreground backdrop-blur-sm",
					isCard
						? "max-w-56 text-[10px] leading-3.5"
						: "max-w-sm text-[11px] leading-4",
				)}
			>
				{message}
			</p>
			<Button
				size="sm"
				className={cn("rounded-full", isCard ? "h-7 px-3 text-xs" : "px-5")}
				onClick={onRetry}
			>
				Tentar novamente
			</Button>
		</div>
	);
}
