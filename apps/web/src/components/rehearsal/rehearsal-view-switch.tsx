import { Tabs } from "@base-ui/react/tabs";
import { ClipboardList, MessagesSquare } from "lucide-react";
import { memo } from "react";
import type { RehearsalActivityWorkspace } from "@/lib/rehearsal-activity-workspace";
import {
	REHEARSAL_WORKSPACE_VIEW,
	type RehearsalWorkspaceView,
} from "@/lib/rehearsal-workspace-view";
import { cn } from "@/lib/utils";
import { useRehearsalActivityWorkspaceSelection } from "./activity-workspace/use-rehearsal-activity-workspace";

/**
 * "Conversa | Atividades" in the header. Switching is instant by design: the
 * Student does it tens of times per session, so only the indicator moves
 * (150 ms, transform only) and the views themselves never animate. The
 * Activities tab carries progress, so it is visible from the conversation.
 */
export const RehearsalViewSwitch = memo(function RehearsalViewSwitch({
	view,
	activityCount,
	activityWorkspace,
}: {
	view: RehearsalWorkspaceView;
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

	return (
		<Tabs.List
			activateOnFocus
			aria-label="Seções da Rehearsal"
			className="relative grid grid-cols-2 rounded-full border border-border/60 bg-secondary/60 p-0.5"
		>
			<Tabs.Indicator className="pointer-events-none absolute inset-y-0.5 left-0 w-(--active-tab-width) translate-x-(--active-tab-left) rounded-full bg-background shadow-sm transition-transform duration-150 ease-out motion-reduce:transition-none" />
			<RehearsalViewTab
				view={REHEARSAL_WORKSPACE_VIEW.CONVERSATION}
				selected={!activitiesSelected}
				shortcut="Alt+1"
			>
				<MessagesSquare className="size-4 shrink-0" />
				<span>Conversa</span>
			</RehearsalViewTab>
			<RehearsalViewTab
				view={REHEARSAL_WORKSPACE_VIEW.ACTIVITIES}
				selected={activitiesSelected}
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
						<span className="sr-only">
							Há atividades que precisam de atenção
						</span>
					</>
				) : null}
			</RehearsalViewTab>
		</Tabs.List>
	);
});

function RehearsalViewTab({
	view,
	selected,
	shortcut,
	children,
}: {
	view: RehearsalWorkspaceView;
	selected: boolean;
	shortcut: string;
	children: React.ReactNode;
}) {
	return (
		<Tabs.Tab
			value={view}
			aria-keyshortcuts={shortcut}
			title={shortcut}
			className={cn(
				"relative z-10 flex h-8 items-center justify-center gap-1.5 rounded-full px-3 text-xs font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
				selected
					? "text-foreground"
					: "text-muted-foreground hover:text-foreground",
			)}
		>
			{children}
		</Tabs.Tab>
	);
}
