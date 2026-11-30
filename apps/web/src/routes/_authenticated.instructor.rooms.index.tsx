import {
	getConstantEnumerationValues,
	ROOM_COMMAND,
	ROOM_LIFECYCLE_STATE,
} from "@rehearsal/shared";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
	ChevronLeft,
	ChevronRight,
	Eye,
	Pencil,
	Plus,
	Search,
} from "lucide-react";
import { useMemo, useState } from "react";
import {
	RoomLifecycleBadge,
	RoomLifecycleControls,
	roomLifecycle,
} from "@/components/instructor/room-lifecycle";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatDueDateForViewer } from "@/lib/room-due-date";
import { cn } from "@/lib/utils";
import {
	instructorRoomsPageDictionary,
	usePageTranslations,
} from "@/localization";
import { listRehearsalRooms } from "@/api/rooms";
import { requireRouteRehearsalApiData } from "@/lib/route-api-data";
import type { Room } from "@rehearsal/shared/contracts/room";

export const Route = createFileRoute("/_authenticated/instructor/rooms/")({
	loader: async ({ abortController, location }) => ({
		rooms: requireRouteRehearsalApiData(
			await listRehearsalRooms(abortController.signal),
			location.href,
		),
	}),
	head: ({ match }) => ({
		meta: [
			{
				title: `${instructorRoomsPageDictionary[match.context.locale].instructorRoomsPageTitle} | Rehearsal`,
			},
		],
	}),
	component: RoomsPage,
});

const REHEARSAL_ROOM_FILTER = {
	ALL: "all",
	...ROOM_LIFECYCLE_STATE,
} as const;
const REHEARSAL_ROOM_FILTER_VALUES = getConstantEnumerationValues(
	REHEARSAL_ROOM_FILTER,
);
type Filter = (typeof REHEARSAL_ROOM_FILTER_VALUES)[number];
const REHEARSAL_ROOM_FILTER_LABEL = {
	[REHEARSAL_ROOM_FILTER.ALL]: "Todas",
	[REHEARSAL_ROOM_FILTER.PUBLISHED]: "Publicadas",
	[REHEARSAL_ROOM_FILTER.DRAFT]: "Rascunhos",
	[REHEARSAL_ROOM_FILTER.ARCHIVED]: "Arquivadas",
} satisfies Record<Filter, string>;
const PAGE_SIZE = 8;

function RoomsPage() {
	const { rooms } = Route.useLoaderData();
	const t = usePageTranslations(instructorRoomsPageDictionary);
	const [filter, setFilter] = useState<Filter>(REHEARSAL_ROOM_FILTER.ALL);
	const [query, setQuery] = useState("");
	const [page, setPage] = useState(1);
	const visibleRooms = useMemo(() => {
		const normalized = query.trim().toLocaleLowerCase("pt-BR");
		return rooms.filter((room) => {
			const matchesStatus =
				filter === REHEARSAL_ROOM_FILTER.ALL || roomLifecycle(room) === filter;
			const matchesQuery =
				!normalized ||
				room.name.toLocaleLowerCase("pt-BR").includes(normalized) ||
				(room.invitationCode ?? "")
					.toLocaleLowerCase("pt-BR")
					.includes(normalized);
			return matchesStatus && matchesQuery;
		});
	}, [filter, query, rooms]);
	const pageCount = Math.max(1, Math.ceil(visibleRooms.length / PAGE_SIZE));
	const currentPage = Math.min(page, pageCount);
	const paginatedRooms = visibleRooms.slice(
		(currentPage - 1) * PAGE_SIZE,
		currentPage * PAGE_SIZE,
	);
	const firstResult = visibleRooms.length
		? (currentPage - 1) * PAGE_SIZE + 1
		: 0;
	const lastResult = Math.min(currentPage * PAGE_SIZE, visibleRooms.length);

	return (
		<div className="space-y-7">
			<header className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
				<div className="max-w-xl">
					<h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
						{t.instructorRoomsPageTitle}
					</h1>
					<p className="mt-2 text-sm leading-6 text-muted-foreground">
						{t.instructorRoomsPageDescription}
					</p>
				</div>
				<Link
					to="/instructor/rooms/new"
					className={cn(buttonVariants(), "h-10 px-4")}
				>
					<Plus className="size-4" /> {t.instructorRoomsCreateRoomActionLabel}
				</Link>
			</header>

			<section
				aria-label={t.instructorRoomsFilterGroupLabel}
				className="space-y-3 border-y border-border py-4"
			>
				<div className="flex flex-wrap gap-2">
					{REHEARSAL_ROOM_FILTER_VALUES.map((value) => (
						<button
							type="button"
							key={value}
							onClick={() => {
								setFilter(value);
								setPage(1);
							}}
							className={cn(
								"rounded-md border px-3 py-1.5 text-sm font-medium transition-colors active:translate-y-px",
								filter === value
									? "border-foreground bg-foreground text-background"
									: "bg-background text-muted-foreground",
							)}
						>
							{REHEARSAL_ROOM_FILTER_LABEL[value]}
						</button>
					))}
				</div>
				<label htmlFor="room-search" className="relative block max-w-md">
					<span className="sr-only">{t.instructorRoomsSearchFieldLabel}</span>
					<Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
					<Input
						id="room-search"
						value={query}
						onChange={(event) => {
							setQuery(event.target.value);
							setPage(1);
						}}
						placeholder={t.instructorRoomsSearchFieldPlaceholder}
						className="pl-9"
					/>
				</label>
			</section>

			<section aria-labelledby="rooms-list-title">
				<div className="mb-3 flex items-baseline justify-between gap-4">
					<h2 id="rooms-list-title" className="text-base font-semibold">
						{t.instructorRoomsListHeading}
					</h2>
					<span className="text-sm tabular-nums text-muted-foreground">
						{visibleRooms.length} {visibleRooms.length === 1 ? "sala" : "salas"}
					</span>
				</div>
				{visibleRooms.length ? (
					<div className="overflow-hidden rounded-lg border border-border bg-background">
						<div className="hidden grid-cols-[minmax(0,1fr)_auto] items-center gap-6 border-b bg-muted/45 px-5 py-2.5 text-xs font-medium text-muted-foreground lg:grid">
							<span>Sala</span>
							<span className="pr-1">Ações</span>
						</div>
						<ul className="divide-y divide-border">
							{paginatedRooms.map((room) => (
								<RoomItem key={room.id} room={room} />
							))}
						</ul>
						<div className="flex flex-col gap-3 border-t bg-muted/20 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
							<p className="text-sm tabular-nums text-muted-foreground">
								Mostrando {firstResult}–{lastResult} de {visibleRooms.length}
							</p>
							<nav
								aria-label="Paginação das salas"
								className="flex items-center gap-2"
							>
								<button
									type="button"
									className={cn(
										buttonVariants({ variant: "outline", size: "sm" }),
										"px-2.5",
									)}
									disabled={currentPage === 1}
									onClick={() => setPage((value) => Math.max(1, value - 1))}
								>
									<ChevronLeft className="size-4" />
									<span className="sr-only sm:not-sr-only">Anterior</span>
								</button>
								<span className="min-w-20 text-center text-sm tabular-nums text-muted-foreground">
									{currentPage} de {pageCount}
								</span>
								<button
									type="button"
									className={cn(
										buttonVariants({ variant: "outline", size: "sm" }),
										"px-2.5",
									)}
									disabled={currentPage === pageCount}
									onClick={() =>
										setPage((value) => Math.min(pageCount, value + 1))
									}
								>
									<span className="sr-only sm:not-sr-only">Próxima</span>
									<ChevronRight className="size-4" />
								</button>
							</nav>
						</div>
					</div>
				) : (
					<div className="border border-dashed border-border p-8 text-center">
						<p className="font-medium">{t.instructorRoomsEmptyStateTitle}</p>
						<p className="mt-1 text-sm text-muted-foreground">
							{t.instructorRoomsEmptyStateDescription}
						</p>
					</div>
				)}
			</section>
		</div>
	);
}

function RoomItem({ room }: { room: Room }) {
	const isDraftEditAllowed = room.allowedCommands.includes(
		ROOM_COMMAND.EDIT_DRAFT,
	);
	return (
		<li className="grid gap-4 px-4 py-4 transition-colors hover:bg-muted/25 sm:px-5 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center lg:gap-6">
			<div className="min-w-0">
				<div className="flex flex-wrap items-center gap-2">
					<h3 className="truncate font-medium">{room.name}</h3>
					<RoomLifecycleBadge lifecycle={roomLifecycle(room)} />
				</div>
				<div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted-foreground">
					<span>
						Código:{" "}
						<strong className="font-mono font-medium text-foreground">
							{room.invitationCode ?? "indisponível"}
						</strong>
					</span>
					<span>
						{room.conversationDurationSeconds
							? `${Math.round(room.conversationDurationSeconds / 60)} min de conversa`
							: "Duração não definida"}
					</span>
					<span>
						{room.dueAt
							? `Prazo: ${formatDueDateForViewer(room.dueAt)}`
							: "Sem prazo definido"}
					</span>
					<span>Atualizada em {formatDate(room.updatedAt)}</span>
				</div>
			</div>
			<div className="flex flex-wrap items-start gap-1.5 lg:justify-end">
				{isDraftEditAllowed ? (
					<Link
						to="/instructor/rooms/$roomId/edit"
						params={{ roomId: room.id }}
						className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
					>
						<Pencil className="size-3.5" />
						Editar
					</Link>
				) : null}
				<RoomLifecycleControls room={room} />
				<Link
					to="/instructor/$roomId/evidence"
					params={{ roomId: room.id }}
					className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
				>
					<Eye className="size-3.5" /> Evidências
				</Link>
			</div>
		</li>
	);
}

function formatDate(value: string) {
	const date = new Date(value);
	return Number.isNaN(date.getTime())
		? "data indisponível"
		: new Intl.DateTimeFormat("pt-BR", {
				day: "2-digit",
				month: "short",
				year: "numeric",
			}).format(date);
}
