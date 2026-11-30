import { ROOM_LIFECYCLE_STATE } from "@rehearsal/shared";
import { createFileRoute, Link } from "@tanstack/react-router";
import { motion, useReducedMotion } from "framer-motion";
import { Plus } from "lucide-react";
import { groupRoomsByLifecycle } from "@/components/instructor/room-lifecycle";
import { Button } from "@/components/ui/button";
import { instructorPageDictionary, usePageTranslations } from "@/localization";
import { listRehearsalRooms } from "@/api/rooms";
import { requireRouteRehearsalApiData } from "@/lib/route-api-data";

/**
 * Shape rule for the instructor workspace: panels are `rounded-2xl`,
 * interactive controls are pills (`rounded-full`), inputs are `rounded-xl`.
 */
export const Route = createFileRoute("/_authenticated/instructor/")({
	loader: async ({ abortController, location }) => ({
		rooms: requireRouteRehearsalApiData(
			await listRehearsalRooms(abortController.signal),
			location.href,
		),
	}),
	pendingComponent: OverviewSkeleton,
	head: ({ match }) => ({
		meta: [
			{
				title: `${instructorPageDictionary[match.context.locale].instructorDashboardPageTitle} | Rehearsal`,
			},
		],
	}),
	component: InstructorOverview,
});

function InstructorOverview() {
	const { rooms } = Route.useLoaderData();
	const reduceMotion = useReducedMotion();
	const t = usePageTranslations(instructorPageDictionary);

	const roomsByLifecycle = groupRoomsByLifecycle(rooms);
	const published = roomsByLifecycle[ROOM_LIFECYCLE_STATE.PUBLISHED];
	const drafts = roomsByLifecycle[ROOM_LIFECYCLE_STATE.DRAFT];
	const archived = roomsByLifecycle[ROOM_LIFECYCLE_STATE.ARCHIVED];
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
						{t.instructorDashboardPageTitle}
					</h1>
					<p className="mt-2 text-sm leading-6 text-muted-foreground">
						{t.instructorDashboardPageDescription}
					</p>
				</div>
				<CreateRoomButton label={t.instructorDashboardCreateRoomActionLabel} />
			</header>

			<section aria-label={t.instructorDashboardRoomsSummaryLabel}>
				<dl className="grid grid-cols-1 gap-4 sm:grid-cols-3">
					<SummaryTile
						label={t.instructorDashboardPublishedRoomsSummaryLabel}
						value={published.length}
						accent
					/>
					<SummaryTile
						label={t.instructorDashboardDraftRoomsSummaryLabel}
						value={drafts.length}
					/>
					<SummaryTile
						label={t.instructorDashboardArchivedRoomsSummaryLabel}
						value={archived.length}
					/>
				</dl>
			</section>
		</motion.div>
	);
}

function CreateRoomButton({ label }: { label: string }) {
	return (
		<Button
			nativeButton={false}
			className="group h-12 rounded-full bg-primary pl-6 pr-2 text-sm font-medium text-primary-foreground shadow-sm transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] hover:bg-primary/90 active:scale-[0.98]"
			render={<Link to="/instructor/rooms/new" />}
		>
			{label}
			<span className="ml-3 flex size-8 items-center justify-center rounded-full bg-primary-foreground/15 transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] group-hover:translate-x-0.5 group-hover:-translate-y-px">
				<Plus className="size-4" strokeWidth={2} />
			</span>
		</Button>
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

function OverviewSkeleton() {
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
		</div>
	);
}
