import { ClipboardList, MessagesSquare } from "lucide-react";
import { type KeyboardEvent, memo } from "react";
import type { RehearsalActivityWorkspace } from "@/lib/rehearsal-activity-workspace";
import {
	REHEARSAL_WORKSPACE_VIEW,
	type RehearsalWorkspaceView,
} from "@/lib/rehearsal-workspace-view";
import { cn } from "@/lib/utils";
import { REHEARSAL_ACTIVITIES_PANE_ID } from "./activity-workspace/activities-pane";
import { useRehearsalActivityWorkspaceSelection } from "./activity-workspace/use-rehearsal-activity-workspace";

export const REHEARSAL_CONVERSATION_AREA_ID = "rehearsal-conversa";

/**
 * "Conversa | Atividades" in the header. Switching is instant by design: the
 * Student does it tens of times per session, so only the indicator moves
 * (150 ms, transform only) and the views themselves never animate. The
 * Activities tab carries progress, so it is visible from the conversation.
 */
export const RehearsalViewSwitch = memo(function RehearsalViewSwitch({
	view,
	onViewChange,
	activityCount,
	activityWorkspace,
}: {
	view: RehearsalWorkspaceView;
	onViewChange: (view: RehearsalWorkspaceView) => void;
	activityCount: number;
	activityWorkspace: RehearsalActivityWorkspace;
}) {
	const answeredCount = useRehearsalActivityWorkspaceSelection(
		activityWorkspace,
		(snapshot) => snapshot.answeredActivityCount,
	);
	const needsAttention = useRehearsalActivityWorkspaceSelection(
		activityWorkspace,
		(snapshot) =>
			!snapshot.draftStorageAvailable || snapshot.missingActivityIds.length > 0,
	);
	const activitiesSelected = view === REHEARSAL_WORKSPACE_VIEW.ACTIVITIES;

	const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
		if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
		event.preventDefault();
		const next = activitiesSelected
			? REHEARSAL_WORKSPACE_VIEW.CONVERSATION
			: REHEARSAL_WORKSPACE_VIEW.ACTIVITIES;
		onViewChange(next);
		event.currentTarget
			.querySelector<HTMLButtonElement>(`[data-view-tab="${next}"]`)
			?.focus();
	};

	return (
		<div
			role="tablist"
			aria-label="Seções da Rehearsal"
			onKeyDown={handleKeyDown}
			className="relative grid grid-cols-2 rounded-full border border-border/60 bg-secondary/60 p-0.5"
		>
			<span
				aria-hidden="true"
				className="pointer-events-none absolute inset-y-0.5 left-0.5 w-[calc(50%-2px)] rounded-full bg-background shadow-sm transition-transform duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none"
				style={{
					transform: activitiesSelected ? "translateX(100%)" : undefined,
				}}
			/>
			<RehearsalViewTab
				view={REHEARSAL_WORKSPACE_VIEW.CONVERSATION}
				selected={!activitiesSelected}
				controls={REHEARSAL_CONVERSATION_AREA_ID}
				onSelect={onViewChange}
				shortcut="Alt+1"
			>
				<MessagesSquare className="size-4 shrink-0" />
				<span>Conversa</span>
			</RehearsalViewTab>
			<RehearsalViewTab
				view={REHEARSAL_WORKSPACE_VIEW.ACTIVITIES}
				selected={activitiesSelected}
				controls={REHEARSAL_ACTIVITIES_PANE_ID}
				onSelect={onViewChange}
				shortcut="Alt+2"
			>
				<ClipboardList className="size-4 shrink-0" />
				<span>Atividades</span>
				{activityCount > 0 ? (
					<span className="text-[11px] tabular-nums text-muted-foreground">
						{answeredCount}/{activityCount}
					</span>
				) : null}
				{needsAttention ? (
					<>
						<span
							aria-hidden="true"
							className="size-1.5 rounded-full bg-amber-500"
						/>
						<span className="sr-only">Há atividades que precisam de atenção</span>
					</>
				) : null}
			</RehearsalViewTab>
		</div>
	);
});

function RehearsalViewTab({
	view,
	selected,
	controls,
	onSelect,
	shortcut,
	children,
}: {
	view: RehearsalWorkspaceView;
	selected: boolean;
	controls: string;
	onSelect: (view: RehearsalWorkspaceView) => void;
	shortcut: string;
	children: React.ReactNode;
}) {
	return (
		<button
			type="button"
			role="tab"
			data-view-tab={view}
			aria-selected={selected}
			aria-controls={controls}
			aria-keyshortcuts={shortcut}
			tabIndex={selected ? 0 : -1}
			title={shortcut}
			onClick={() => onSelect(view)}
			className={cn(
				"relative z-10 flex h-8 items-center justify-center gap-1.5 rounded-full px-3 text-xs font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
				selected
					? "text-foreground"
					: "text-muted-foreground hover:text-foreground",
			)}
		>
			{children}
		</button>
	);
}
