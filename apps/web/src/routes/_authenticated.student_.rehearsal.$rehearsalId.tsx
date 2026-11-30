import {
	createFileRoute,
	Link,
	redirect,
	useRouter,
} from "@tanstack/react-router";
import { useCallback } from "react";
import { ClipboardList, TriangleAlert } from "lucide-react";
import {
	ActivityWorkspacePanel,
	useRehearsalActivityWorkspaceController,
} from "@/components/rehearsal/activity-workspace-panel";
import { RehearsalInstructorReviewCard } from "@/components/rehearsal/rehearsal-feedback";
import { RehearsalOnboarding } from "@/components/rehearsal/rehearsal-onboarding";
import { RehearsalHeader } from "@/components/rehearsal/rehearsal-header";
import { RehearsalTimer } from "@/components/rehearsal/rehearsal-timer";
import { RehearsalStage } from "@/components/rehearsal/rehearsal-stage";
import { TranscriptPanel } from "@/components/rehearsal/transcript-panel";
import {
	ResizableHandle,
	ResizablePanel,
	ResizablePanelGroup,
} from "@/components/ui/resizable";
import { Button, buttonVariants } from "@/components/ui/button";
import {
	Sheet,
	SheetContent,
	SheetDescription,
	SheetTitle,
	SheetTrigger,
} from "@/components/ui/sheet";
import { RehearsalDevtoolsMount } from "@/devtools";
import { useRehearsalWorkspaceRuntime } from "@/hooks/useRehearsalWorkspaceRuntime";
import {
	getRehearsalWorkspaceSnapshot,
	type RehearsalLifecycleSnapshotCorruptedFailure,
	type RehearsalWorkspaceSnapshot,
} from "@/api/rehearsals";
import { requireRouteRehearsalApiData } from "@/lib/route-api-data";

/** Narrowest the transcript may render before a drag collapses it entirely. */
const TRANSCRIPT_MIN_PX = 320;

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
		<RehearsalWorkspaceRoute
			key={result.rehearsal.rehearsalId}
			rehearsal={result.rehearsal}
		/>
	);
}

function RehearsalWorkspaceRoute({
	rehearsal,
}: {
	rehearsal: RehearsalWorkspaceSnapshot;
}) {
	const router = useRouter();
	const workspace = rehearsal.workspace;
	const room = workspace.room;
	const interactionAccess = rehearsal.onboarding.interactionAccess;
	const {
		boot,
		audioControls,
		isOnboardingVisible,
		requestRehearsalStart,
		retryRehearsalRuntime,
	} = useRehearsalWorkspaceRuntime(rehearsal);

	// Finalize is the only completion action, so the workspace reloads from the
	// server rather than inferring the completed state locally.
	const reloadRehearsalWorkspace = useCallback(() => {
		void router.invalidate();
	}, [router]);
	const activityWorkspaceController = useRehearsalActivityWorkspaceController({
		rehearsalId: rehearsal.rehearsalId,
		activities: workspace.activities,
		activityResponseEditingAllowed:
			interactionAccess?.activityResponseEditingAllowed === true,
		finalizationRequiresConversationEndConfirmation:
			interactionAccess?.finalizationRequiresConversationEndConfirmation ===
			true,
		snapshotActivityResponses: rehearsal.activityResponses,
		reloadRehearsalWorkspace,
	});
	const renderRehearsalActivityWorkspacePanel = (className?: string) => (
		<ActivityWorkspacePanel
			activities={workspace.activities}
			lifecycleState={workspace.rehearsal.lifecycleState}
			activityWorkspaceController={activityWorkspaceController}
			className={className}
		/>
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
		<div className="flex h-dvh w-full flex-col overflow-hidden bg-background">
			<RehearsalHeader
				roomName={room.name}
				stakeholderName={workspace.avatar?.name.trim() || null}
				lifecycleState={workspace.rehearsal.lifecycleState}
				isSceneLoading={boot.isOverlayVisible}
				actions={
					<Sheet
						placement="bottom"
						detents={["content", "full"]}
						defaultDetent="full"
					>
						<SheetTrigger render={<Button variant="outline" size="sm" />}>
							<ClipboardList className="size-4" />
							<span className="hidden sm:inline">Atividades</span>
						</SheetTrigger>
						<SheetContent>
							<div className="flex items-center justify-between gap-3 border-b px-4 pb-3">
								<SheetTitle className="text-sm font-medium">
									Atividades
								</SheetTitle>
								<RehearsalTimer
									lifecycleState={workspace.rehearsal.lifecycleState}
									isSceneLoading={boot.isOverlayVisible}
								/>
							</div>
							<SheetDescription className="sr-only">
								Edite respostas e finalize a prática
							</SheetDescription>
							{renderRehearsalActivityWorkspacePanel(
								"h-auto min-h-0 flex-1 border-l-0",
							)}
						</SheetContent>
					</Sheet>
				}
			/>
			{rehearsal.review ? (
				<RehearsalInstructorReviewCard review={rehearsal.review} />
			) : null}
			{/*
			 * v4 sizes: strings are percentages, bare numbers are pixels. The
			 * transcript opens at 35% of the stage and can be dragged shut, but it
			 * never renders narrower than TRANSCRIPT_MIN_PX — below that the drag
			 * snaps it to fully collapsed instead of squeezing the messages.
			 */}
			<ResizablePanelGroup
				id="rehearsal"
				orientation="horizontal"
				className="min-h-0 flex-1"
			>
				<ResizablePanel
					id="transcript"
					defaultSize="35%"
					minSize={TRANSCRIPT_MIN_PX}
					maxSize="50%"
					collapsible
					collapsedSize={0}
				>
					<TranscriptPanel
						initialMessages={rehearsal.messages}
						workspace={workspace}
					/>
				</ResizablePanel>
				<ResizableHandle withHandle />
				<ResizablePanel id="stage" defaultSize="65%" minSize="30%">
					<RehearsalStage boot={boot} onRetry={retryRehearsalRuntime} />
				</ResizablePanel>
			</ResizablePanelGroup>

			{/* Development only; renders nothing in production builds. */}
			<RehearsalDevtoolsMount
				onEngineOfflineChange={audioControls.setEngineOffline}
			/>
		</div>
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
