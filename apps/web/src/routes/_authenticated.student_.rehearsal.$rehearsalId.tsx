import { Tabs } from "@base-ui/react/tabs";
import {
	createFileRoute,
	Link,
	redirect,
	useRouter,
} from "@tanstack/react-router";
import { TriangleAlert } from "lucide-react";
import { useCallback, useEffect, useMemo } from "react";
import {
	getRehearsalWorkspaceSnapshot,
	type RehearsalLifecycleSnapshotCorruptedFailure,
	type RehearsalWorkspaceSnapshot,
} from "@/api/rehearsals";
import {
	REHEARSAL_ACTIVITIES_PANE_HEADING_ID,
	RehearsalActivitiesPane,
} from "@/components/rehearsal/activity-workspace/activities-pane";
import { useRehearsalActivityWorkspace } from "@/components/rehearsal/activity-workspace/use-rehearsal-activity-workspace";
import { RehearsalLiveAgentRecovery } from "@/components/rehearsal/live-agent-recovery";
import { RehearsalMicrophoneSystemMuteAlert } from "@/components/rehearsal/microphone-system-mute-alert";
import { RehearsalHeader } from "@/components/rehearsal/rehearsal-header";
import { RehearsalOnboarding } from "@/components/rehearsal/rehearsal-onboarding";
import {
	REHEARSAL_STAGE_PRESENTATION,
	RehearsalStage,
} from "@/components/rehearsal/rehearsal-stage";
import { RehearsalViewSwitch } from "@/components/rehearsal/rehearsal-view-switch";
import { RehearsalWorkspaceLayout } from "@/components/rehearsal/rehearsal-workspace-layout";
import { TranscriptPanel } from "@/components/rehearsal/transcript-panel";
import { buttonVariants } from "@/components/ui/button";
import { RehearsalDevtoolsMount } from "@/devtools";
import { RehearsalRenderProbe } from "@/devtools/render-probe";
import { useRehearsalWorkspaceRuntime } from "@/hooks/useRehearsalWorkspaceRuntime";
import { useRehearsalWorkspaceView } from "@/hooks/useRehearsalWorkspaceView";
import {
	REHEARSAL_WORKSPACE_VIEW,
	RehearsalWorkspaceSearchSchema,
	readRehearsalWorkspaceViewShortcut,
	readRequestedRehearsalWorkspaceView,
} from "@/lib/rehearsal-workspace-view";
import { requireRouteRehearsalApiData } from "@/lib/route-api-data";

/**
 * The Rehearsal page.
 *
 * Filed under `student_` so the URL stays inside the Student workspace while
 * the route escapes `StudentShell`: the stage is full-bleed and its own header
 * replaces the workspace sidebar. Authentication still comes from the
 * `_authenticated` layout above it.
 */
export const Route = createFileRoute(
	"/_authenticated/student_/rehearsal/$rehearsalId",
)({
	// A link may request the Activities view; switching is page state and
	// never reloads the workspace snapshot (there are no `loaderDeps`).
	validateSearch: RehearsalWorkspaceSearchSchema,
	loader: async ({ abortController, location, params }) => {
		const result = await getRehearsalWorkspaceSnapshot(
			params.rehearsalId,
			abortController.signal,
		);
		// A Rehearsal the API refuses as inconsistent is not a transport
		// failure: it has a dedicated screen, so it stays a value.
		if (result.ok && result.rehearsal.rehearsalId !== params.rehearsalId) {
			throw redirect({
				to: "/student/rehearsal/$rehearsalId",
				params: { rehearsalId: result.rehearsal.rehearsalId },
				replace: true,
			});
		}
		if (result.ok || result.corruptedFailure) return result;
		return requireRouteRehearsalApiData(
			{ ok: false, failure: result.failure },
			location.href,
		);
	},
	head: () => ({ meta: [{ title: "Rehearsal" }] }),
	component: RehearsalRoute,
});

/**
 * The API is the only judge of whether a persisted Rehearsal can be opened.
 * This route renders that verdict and nothing more: a refused Rehearsal never
 * reaches the workspace, so no hook below has to defend against a lifecycle
 * the domain already rejected.
 */
function RehearsalRoute() {
	const result = Route.useLoaderData();
	if (!result.ok) {
		return <RehearsalUnavailable failure={result.corruptedFailure} />;
	}
	return (
		<RehearsalRenderProbe id="workspace-route">
			<RehearsalWorkspaceRoute
				key={result.rehearsal.rehearsalId}
				rehearsal={result.rehearsal}
			/>
		</RehearsalRenderProbe>
	);
}

function RehearsalWorkspaceRoute({
	rehearsal,
}: {
	rehearsal: RehearsalWorkspaceSnapshot;
}) {
	const router = useRouter();
	const requestedView = Route.useSearch({
		select: readRequestedRehearsalWorkspaceView,
	});
	const [view, changeRehearsalWorkspaceView] = useRehearsalWorkspaceView(
		rehearsal.rehearsalId,
		requestedView,
	);
	const workspace = rehearsal.workspace;
	const room = workspace.room;
	const interactionAccess = rehearsal.onboarding.interactionAccess;
	const stakeholderName = workspace.avatar?.name.trim() || null;
	const finalizationRequiresConversationEndConfirmation =
		interactionAccess?.finalizationRequiresConversationEndConfirmation === true;
	const {
		boot,
		audioControls,
		isOnboardingVisible,
		requestRehearsalStart,
		retryRehearsalRuntime,
	} = useRehearsalWorkspaceRuntime(rehearsal);

	// Finalize is the only completion action and the only write of Activity
	// answers, so the workspace reloads from the server rather than inferring
	// the completed state locally.
	const reloadRehearsalWorkspace = useCallback(() => {
		void router.invalidate();
	}, [router]);
	const rehearsalReadOnly = rehearsal.readOnlyReason !== null;
	const activityWorkspace = useRehearsalActivityWorkspace({
		rehearsalId: rehearsal.rehearsalId,
		activities: workspace.activities,
		rehearsalReadOnly,
		activityResponseEditingAllowed:
			interactionAccess?.activityResponseEditingAllowed === true,
		snapshotActivityResponses: rehearsal.activityResponses,
		reloadRehearsalWorkspace,
	});

	const openConversation = useCallback(
		() => changeRehearsalWorkspaceView(REHEARSAL_WORKSPACE_VIEW.CONVERSATION),
		[changeRehearsalWorkspaceView],
	);

	useEffect(() => {
		const handleShortcut = (event: KeyboardEvent) => {
			const nextView = readRehearsalWorkspaceViewShortcut(event);
			if (!nextView) return;
			event.preventDefault();
			changeRehearsalWorkspaceView(nextView);
			if (nextView === REHEARSAL_WORKSPACE_VIEW.ACTIVITIES) {
				// After the commit that reveals the pane.
				requestAnimationFrame(() =>
					document
						.getElementById(REHEARSAL_ACTIVITIES_PANE_HEADING_ID)
						?.focus(),
				);
			}
		};
		window.addEventListener("keydown", handleShortcut);
		return () => window.removeEventListener("keydown", handleShortcut);
	}, [changeRehearsalWorkspaceView]);

	const viewSwitch = useMemo(
		() => (
			<RehearsalViewSwitch
				view={view}
				activityCount={workspace.activities.length}
				activityWorkspace={activityWorkspace}
			/>
		),
		[view, workspace.activities.length, activityWorkspace],
	);

	if (isOnboardingVisible) {
		return (
			<RehearsalOnboarding
				onboarding={rehearsal.onboarding}
				onStart={requestRehearsalStart}
			/>
		);
	}

	return (
		<Tabs.Root
			value={view}
			onValueChange={(next) => {
				if (
					next === REHEARSAL_WORKSPACE_VIEW.CONVERSATION ||
					next === REHEARSAL_WORKSPACE_VIEW.ACTIVITIES
				)
					changeRehearsalWorkspaceView(next);
			}}
			className="flex h-dvh w-full flex-col overflow-hidden bg-background"
		>
			<RehearsalRenderProbe id="header">
				<RehearsalHeader
					roomName={room.name}
					stakeholderName={stakeholderName}
					lifecycleState={workspace.rehearsal.lifecycleState}
					isSceneLoading={boot.isOverlayVisible}
					actions={viewSwitch}
				/>
			</RehearsalRenderProbe>
			<RehearsalMicrophoneSystemMuteAlert
				phase={boot.phase}
				placement="banner"
			/>
			<RehearsalLiveAgentRecovery
				boot={boot}
				onRetry={retryRehearsalRuntime}
				placement="banner"
			/>
			<RehearsalWorkspaceLayout
				view={view}
				transcript={
					<RehearsalRenderProbe id="transcript">
						<TranscriptPanel
							initialMessages={rehearsal.messages}
							workspace={workspace}
						/>
					</RehearsalRenderProbe>
				}
				stage={
					<RehearsalRenderProbe id="stage">
						<RehearsalStage
							boot={boot}
							onRetry={retryRehearsalRuntime}
							presentation={
								view === REHEARSAL_WORKSPACE_VIEW.ACTIVITIES
									? REHEARSAL_STAGE_PRESENTATION.CARD
									: REHEARSAL_STAGE_PRESENTATION.STAGE
							}
							stakeholderName={stakeholderName}
							onOpenConversation={openConversation}
						/>
					</RehearsalRenderProbe>
				}
				activities={
					<RehearsalRenderProbe id="activities">
						<RehearsalActivitiesPane
							activities={workspace.activities}
							activityWorkspace={activityWorkspace}
							readOnly={rehearsalReadOnly}
							review={rehearsal.review ?? null}
							finalizationRequiresConversationEndConfirmation={
								finalizationRequiresConversationEndConfirmation
							}
						/>
					</RehearsalRenderProbe>
				}
			/>

			{/* Development only; renders nothing in production builds. */}
			<RehearsalDevtoolsMount
				onEngineOfflineChange={audioControls.setEngineOffline}
			/>
		</Tabs.Root>
	);
}

/**
 * The dead end a Student sees when the API refuses their Rehearsal. There is no
 * retry: the record is inconsistent until someone with Instructor access looks
 * at it, so the screen's whole job is to hand over the Room code to quote.
 */
function RehearsalUnavailable({
	failure,
}: {
	failure: RehearsalLifecycleSnapshotCorruptedFailure;
}) {
	const { roomName, roomInvitationCode: roomCode } = failure.details;

	return (
		<div className="flex h-dvh w-full flex-col items-center justify-center gap-6 bg-background px-6 text-center">
			<div className="flex size-12 items-center justify-center rounded-full bg-destructive/10">
				<TriangleAlert className="size-6 text-destructive" />
			</div>
			<div className="max-w-md space-y-2">
				<h1 className="text-balance font-semibold text-lg">
					Erro ao carregar Rehearsal da sala
					{`: ${roomName}`}
				</h1>
				<p className="text-pretty text-muted-foreground text-sm">
					Esta Rehearsal está em um estado inconsistente e não pode ser aberta.
					Contate o seu instrutor
					{roomCode ? " informando o código da Sala abaixo" : ""}.
				</p>
			</div>
			{roomCode ? (
				<div className="space-y-1">
					<p className="text-[11px] text-muted-foreground uppercase tracking-wide">
						Código da Sala
					</p>
					<p className="rounded-md border border-border bg-secondary/50 px-4 py-2 font-mono text-base">
						{roomCode}
					</p>
				</div>
			) : null}
			<Link
				to="/student"
				className={buttonVariants({ variant: "outline", size: "sm" })}
			>
				Voltar para minhas Rehearsals
			</Link>
		</div>
	);
}
