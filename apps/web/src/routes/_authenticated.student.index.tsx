import { STUDENT_REHEARSAL_STATUS } from "@rehearsal/shared";
import { createFileRoute, Link } from "@tanstack/react-router";
import { motion, useReducedMotion } from "framer-motion";
import {
	ArrowRight,
	CalendarClock,
	ClipboardList,
	KeyRound,
	MessagesSquare,
} from "lucide-react";
import { StudentRehearsalStatusBadge } from "@/components/student/rehearsal-status";
import { REHEARSAL_INSTRUCTOR_REVIEW_ANCHOR_ID } from "@/components/rehearsal/rehearsal-feedback";
import { buttonVariants } from "@/components/ui/button";
import { formatDueDateForViewer } from "@/lib/room-due-date";
import { REHEARSAL_WORKSPACE_VIEW } from "@/lib/rehearsal-workspace-view";
import {
	presentStudentRehearsalStatus,
	STUDENT_DASHBOARD_SECTION,
} from "@/lib/student-rehearsal-status-presentation";
import { cn } from "@/lib/utils";
import {
	studentPageDictionary,
	usePageTranslations,
	useUiLocale,
} from "@/localization";
import type { StudentRehearsalSummary } from "@rehearsal/shared/contracts/student";
import { listStudentRehearsals } from "@/api/students";
import { requireRouteRehearsalApiData } from "@/lib/route-api-data";

export const Route = createFileRoute("/_authenticated/student/")({
	// The parent `/student` route already resolved the rehearsal and rejected any
	// non-Student actor, so this loader only fetches what this page renders.
	loader: async ({ abortController, location }) =>
		requireRouteRehearsalApiData(
			await listStudentRehearsals(abortController.signal),
			location.href,
		),
	pendingComponent: WorkspaceSkeleton,
	head: ({ match }) => ({
		meta: [
			{
				title: `${studentPageDictionary[match.context.locale].studentDashboardPageTitle} | Rehearsal`,
			},
		],
	}),
	component: StudentWorkspace,
});

function StudentWorkspace() {
	const { rehearsals } = Route.useLoaderData();
	const reduceMotion = useReducedMotion();
	const t = usePageTranslations(studentPageDictionary);

	const open = rehearsals.filter(
		(item) =>
			presentStudentRehearsalStatus(item.status).dashboardSection ===
			STUDENT_DASHBOARD_SECTION.CONTINUE,
	);
	const closed = rehearsals.filter(
		(item) =>
			presentStudentRehearsalStatus(item.status).dashboardSection ===
			STUDENT_DASHBOARD_SECTION.HISTORY,
	);

	return (
		<motion.div
			initial={reduceMotion ? false : { opacity: 0, y: 12 }}
			animate={{ opacity: 1, y: 0 }}
			transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
			className="space-y-10"
		>
			<header className="flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
				<div className="max-w-xl">
					<span className="brand-hairline block h-[3px] w-14 rounded-full" />
					<h1
						tabIndex={-1}
						className="mt-4 text-3xl font-semibold tracking-tight text-foreground sm:text-4xl"
					>
						{t.studentDashboardPageTitle}
					</h1>
					<p className="mt-2 text-sm leading-6 text-muted-foreground">
						{t.studentDashboardPageDescription}
					</p>
				</div>
				<Link
					to="/student/join"
					className={cn(buttonVariants(), "h-11 rounded-full px-5")}
				>
					<KeyRound className="size-4" />{" "}
					{t.studentDashboardJoinRoomActionLabel}
				</Link>
			</header>

			<section aria-label={t.studentDashboardPageTitle}>
				<dl className="grid grid-cols-1 gap-4 sm:grid-cols-3">
					<SummaryTile
						label={t.studentDashboardInProgressSummaryLabel}
						value={open.length}
						accent
					/>
					<SummaryTile
						label={t.studentDashboardCompletedSummaryLabel}
						value={
							rehearsals.filter(
								(item) => item.status === STUDENT_REHEARSAL_STATUS.COMPLETED,
							).length
						}
					/>
					<SummaryTile
						label={t.studentDashboardTotalRoomsSummaryLabel}
						value={rehearsals.length}
					/>
				</dl>
			</section>

			{rehearsals.length === 0 ? (
				<EmptyState />
			) : (
				<>
					<RehearsalSection
						title={t.studentDashboardContinueSectionLabel}
						emptyMessage={t.studentDashboardNoOpenRehearsalsMessage}
						items={open}
					/>
					<RehearsalSection
						title={t.studentDashboardHistorySectionLabel}
						emptyMessage={t.studentDashboardNothingCompletedMessage}
						items={closed}
					/>
				</>
			)}
		</motion.div>
	);
}

function RehearsalSection({
	title,
	items,
	emptyMessage,
}: {
	title: string;
	items: StudentRehearsalSummary[];
	emptyMessage: string;
}) {
	const headingId = `rehearsals-${title.toLocaleLowerCase("pt-BR")}`;
	return (
		<section aria-labelledby={headingId}>
			<div className="mb-3 flex items-baseline justify-between gap-4">
				<h2 id={headingId} className="text-base font-semibold">
					{title}
				</h2>
				<span className="text-sm tabular-nums text-muted-foreground">
					{items.length}
				</span>
			</div>
			{items.length ? (
				<ul className="grid grid-cols-1 gap-4 lg:grid-cols-2">
					{items.map((item) => (
						<RehearsalCard key={item.rehearsalId} rehearsal={item} />
					))}
				</ul>
			) : (
				<p className="rounded-2xl border border-dashed border-border p-6 text-sm text-muted-foreground">
					{emptyMessage}
				</p>
			)}
		</section>
	);
}

function RehearsalCard({ rehearsal }: { rehearsal: StudentRehearsalSummary }) {
	const t = usePageTranslations(studentPageDictionary);
	const locale = useUiLocale();
	const presentation = presentStudentRehearsalStatus(rehearsal.status);
	const open =
		presentation.dashboardSection === STUDENT_DASHBOARD_SECTION.CONTINUE;

	return (
		<li className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5">
			<div className="flex flex-wrap items-start justify-between gap-3">
				<h3 className="min-w-0 flex-auto break-words text-lg font-medium [overflow-wrap:anywhere]">
					{rehearsal.roomName}
				</h3>
				<StudentRehearsalStatusBadge status={rehearsal.status} />
			</div>

			<p className="text-sm leading-6 text-muted-foreground">
				{t[presentation.hintToken]}
			</p>

			<dl className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted-foreground">
				<Metric
					icon={MessagesSquare}
					label={t.studentDashboardStudentMessageCountLabel}
					value={String(rehearsal.messageCount)}
				/>
				<Metric
					icon={ClipboardList}
					label={
						open
							? t.studentDashboardActivityCountLabel
							: t.studentDashboardActivityResponseCountLabel
					}
					value={
						open
							? String(rehearsal.activityCount)
							: `${rehearsal.activityResponseCount}/${rehearsal.activityCount}`
					}
				/>
				{rehearsal.dueAt ? (
					<Metric
						icon={CalendarClock}
						label={t.studentDashboardRoomDueDateLabel}
						value={formatDueDateForViewer(rehearsal.dueAt)}
					/>
				) : null}
			</dl>

			<div className="flex flex-wrap items-center justify-between gap-3 pt-1">
				<span className="text-xs text-muted-foreground">
					{rehearsal.startedAt
						? `${t.studentDashboardRehearsalStartedAtPrefix} ${formatStudentDashboardDateTime(
								rehearsal.startedAt,
								locale,
								t.studentDashboardDateUnavailableLabel,
							)}`
						: t.studentDashboardRehearsalNotStartedLabel}
					{rehearsal.reviewedAt || rehearsal.activityResponsesReviewedAt ? (
						<>
							{" · "}
							<Link
								to="/student/rehearsal/$rehearsalId"
								params={{ rehearsalId: rehearsal.rehearsalId }}
								// Feedback lives in the Atividades view: the overall review
								// card on top, per-answer feedback under each answer.
								search={{ view: REHEARSAL_WORKSPACE_VIEW.ACTIVITIES }}
								hash={
									rehearsal.reviewedAt
										? REHEARSAL_INSTRUCTOR_REVIEW_ANCHOR_ID
										: undefined
								}
								className="font-medium text-foreground underline underline-offset-2"
							>
								{t.studentDashboardFeedbackAvailableActionLabel}
							</Link>
						</>
					) : null}
				</span>
				<Link
					to="/student/rehearsal/$rehearsalId"
					params={{ rehearsalId: rehearsal.rehearsalId }}
					search={{ view: presentation.workspaceView }}
					className={cn(
						buttonVariants({ variant: open ? "default" : "outline" }),
						"h-10 px-4",
					)}
				>
					{t[presentation.actionLabelToken]}
					<ArrowRight className="size-4" />
				</Link>
			</div>
		</li>
	);
}

function Metric({
	icon: Icon,
	label,
	value,
}: {
	icon: typeof MessagesSquare;
	label: string;
	value: string;
}) {
	return (
		<div className="flex items-center gap-2">
			<Icon className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
			<dt className="text-xs">{label}</dt>
			<dd className="tabular-nums">{value}</dd>
		</div>
	);
}

function SummaryTile({
	label,
	value,
	accent = false,
}: {
	label: string;
	value: number;
	accent?: boolean;
}) {
	return (
		<div className="rounded-2xl border border-border bg-card p-5">
			<dt className="text-sm font-medium text-muted-foreground">{label}</dt>
			<dd
				className={
					accent
						? "mt-3 text-4xl font-semibold tracking-tight text-primary"
						: "mt-3 text-4xl font-semibold tracking-tight text-foreground"
				}
			>
				{value}
			</dd>
		</div>
	);
}

function EmptyState() {
	const t = usePageTranslations(studentPageDictionary);
	return (
		<section className="rounded-2xl border border-dashed border-border p-8 text-center">
			<p className="font-medium">{t.studentDashboardEmptyStateTitle}</p>
			<p className="mx-auto mt-1 max-w-md text-sm leading-6 text-muted-foreground">
				{t.studentDashboardEmptyStateDescription}
			</p>
			<Link
				to="/student/join"
				className={cn(buttonVariants(), "mt-5 h-11 rounded-full px-5")}
			>
				<KeyRound className="size-4" /> {t.studentDashboardJoinRoomActionLabel}
			</Link>
		</section>
	);
}

function formatStudentDashboardDateTime(
	value: string,
	locale: string,
	unavailableLabel: string,
) {
	const date = new Date(value);
	return Number.isNaN(date.getTime())
		? unavailableLabel
		: new Intl.DateTimeFormat(locale, {
				day: "2-digit",
				month: "short",
				hour: "2-digit",
				minute: "2-digit",
			}).format(date);
}

function WorkspaceSkeleton() {
	return (
		<div className="space-y-10" aria-hidden="true">
			<div className="h-14 w-72 animate-pulse rounded-xl bg-muted" />
			<div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
				{[0, 1, 2].map((index) => (
					<div
						key={index}
						className="h-28 animate-pulse rounded-2xl border border-border bg-muted/60"
					/>
				))}
			</div>
			<div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
				{[0, 1].map((index) => (
					<div
						key={index}
						className="h-44 animate-pulse rounded-2xl border border-border bg-muted/60"
					/>
				))}
			</div>
		</div>
	);
}
