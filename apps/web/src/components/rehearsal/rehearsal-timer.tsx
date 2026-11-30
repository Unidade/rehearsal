import {
	REHEARSAL_LIFECYCLE_STATE,
	type RehearsalLifecycleState,
} from "@rehearsal/shared";
import { useRouter } from "@tanstack/react-router";
import { Clock } from "lucide-react";
import { memo, useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { calculateRehearsalCountdownRemainingMs } from "@/lib/rehearsal-countdown";
import { useChatStore } from "@/stores/chat-store";

function formatMmSs(totalSeconds: number): string {
	const m = Math.floor(totalSeconds / 60);
	const s = Math.max(0, totalSeconds % 60);
	return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

const REHEARSAL_PHASE_LABEL = {
	[REHEARSAL_LIFECYCLE_STATE.READY]: "Preparação",
	[REHEARSAL_LIFECYCLE_STATE.CONVERSING]: "Conversa",
	[REHEARSAL_LIFECYCLE_STATE.COMPLETING]: "Atividades",
	[REHEARSAL_LIFECYCLE_STATE.COMPLETED]: "Finalizada",
	[REHEARSAL_LIFECYCLE_STATE.EXPIRED]: "Expirada",
	[REHEARSAL_LIFECYCLE_STATE.ARCHIVED]: "Arquivada",
} satisfies Record<RehearsalLifecycleState, string>;

export const RehearsalTimer = memo(function RehearsalTimer({
	lifecycleState,
	isSceneLoading = false,
}: {
	lifecycleState: RehearsalLifecycleState;
	/** Scene readiness changes presentation only; an established server clock keeps running. */
	isSceneLoading?: boolean;
}) {
	const clockSample = useChatStore((s) => s.rehearsalClockSample);
	const isStakeholderConversationClosed = useChatStore(
		(s) => s.isStakeholderConversationClosed,
	);
	const markRehearsalConversationDeadlineReached = useChatStore(
		(s) => s.markRehearsalConversationDeadlineReached,
	);
	const router = useRouter();
	const [remainingMs, setRemainingMs] = useState<number | null>(null);

	// The countdown is a local rendering of the server's authoritative clock.
	// Reaching zero only locks interaction locally and asks for one fresh
	// snapshot: the API's own clock performs the transition, and only the
	// Student's explicit Finalize completes the Rehearsal.
	useEffect(() => {
		if (clockSample?.deadlineMs == null || isStakeholderConversationClosed) {
			setRemainingMs(null);
			return;
		}
		const tick = () => {
			const nextRemainingMs = calculateRehearsalCountdownRemainingMs(
				clockSample,
				performance.now(),
			);
			setRemainingMs(nextRemainingMs);
			if (nextRemainingMs !== 0) return false;
			markRehearsalConversationDeadlineReached();
			void router.invalidate();
			return true;
		};
		if (tick()) return;
		const id = window.setInterval(() => {
			if (tick()) window.clearInterval(id);
		}, 1000);
		return () => window.clearInterval(id);
	}, [
		clockSample,
		isStakeholderConversationClosed,
		markRehearsalConversationDeadlineReached,
		router,
	]);

	if (clockSample?.deadlineMs == null) return null;

	const displaySeconds = isStakeholderConversationClosed
		? 0
		: Math.ceil(
				(remainingMs ??
					calculateRehearsalCountdownRemainingMs(
						clockSample,
						performance.now(),
					) ??
					0) / 1000,
			);

	return (
		<div className="flex items-center gap-1.5">
			<Clock
				className={cn(
					"size-3",
					isSceneLoading
						? "animate-pulse text-muted-foreground/60"
						: "text-muted-foreground",
				)}
			/>
			<span
				className={cn(
					"text-[10px] font-medium tabular-nums",
					isSceneLoading ? "text-muted-foreground" : "text-foreground",
				)}
			>
				{formatMmSs(displaySeconds)}
			</span>
			<span className="text-[9px] font-medium text-muted-foreground">
				{REHEARSAL_PHASE_LABEL[lifecycleState]}
			</span>
		</div>
	);
});
