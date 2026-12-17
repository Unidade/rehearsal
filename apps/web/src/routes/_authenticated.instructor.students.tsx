import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowUpRight, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { getRoomEvidence } from "@/api/reviews";
import { listRehearsalRooms } from "@/api/rooms";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
	NativeSelect,
	NativeSelectOption,
} from "@/components/ui/native-select";
import { requireRouteRehearsalApiData } from "@/lib/route-api-data";
import { cn } from "@/lib/utils";
import {
	instructorStudentsPageDictionary,
	usePageTranslations,
} from "@/localization";

export const Route = createFileRoute("/_authenticated/instructor/students")({
	// Every Room the Instructor owns, with the Evidence each has collected.
	loader: async ({ abortController, location }) => {
		const rooms = requireRouteRehearsalApiData(
			await listRehearsalRooms(abortController.signal),
			location.href,
		);
		const groups = await Promise.all(
			rooms.map(async (room) => ({
				room,
				entries: requireRouteRehearsalApiData(
					await getRoomEvidence(room.id, abortController.signal),
					location.href,
				).rehearsals,
			})),
		);
		return { groups };
	},
	head: ({ match }) => ({
		meta: [
			{
				title: `${instructorStudentsPageDictionary[match.context.locale].instructorStudentsPageTitle} | Rehearsal`,
			},
		],
	}),
	component: StudentsPage,
});

type Participation = {
	roomId: string;
	roomName: string;
	rehearsalId: string;
	startedAt: string | null;
	completedAt: string | null;
};
type Student = {
	id: string;
	name: string;
	email: string;
	participations: Participation[];
};

function StudentsPage() {
	const { groups } = Route.useLoaderData();
	const t = usePageTranslations(instructorStudentsPageDictionary);
	const students = useMemo(() => {
		const byId = new Map<string, Student>();
		for (const { room, entries } of groups) {
			for (const entry of entries) {
				const student = byId.get(entry.rehearsal.student.id) ?? {
					...entry.rehearsal.student,
					participations: [],
				};
				student.participations.push({
					roomId: room.id,
					roomName: room.name,
					rehearsalId: entry.rehearsal.id,
					startedAt: entry.rehearsal.startedAt,
					completedAt: entry.rehearsal.completedAt,
				});
				byId.set(student.id, student);
			}
		}
		return [...byId.values()].sort((a, b) =>
			a.name.localeCompare(b.name, "pt-BR"),
		);
	}, [groups]);
	const [query, setQuery] = useState("");
	const [roomId, setRoomId] = useState("all");
	const [selectedId, setSelectedId] = useState<string | null>(null);
	const rooms = groups.map(({ room }) => room);
	const visible = students.filter((student) => {
		const normalized = query.trim().toLocaleLowerCase("pt-BR");
		return (
			(!normalized ||
				`${student.name} ${student.email}`
					.toLocaleLowerCase("pt-BR")
					.includes(normalized)) &&
			(roomId === "all" ||
				student.participations.some((item) => item.roomId === roomId))
		);
	});
	const selected =
		visible.find((student) => student.id === selectedId) ?? visible[0] ?? null;

	return (
		<div className="space-y-8">
			<header className="max-w-xl">
				<h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
					{t.instructorStudentsPageTitle}
				</h1>
				<p className="mt-2 text-sm leading-6 text-muted-foreground">
					{t.instructorStudentsPageDescription}
				</p>
			</header>
			<section
				aria-label={t.instructorStudentsFilterGroupLabel}
				className="grid gap-3 border-y border-border py-4 md:grid-cols-[minmax(0,1fr)_16rem]"
			>
				<label htmlFor="student-search" className="relative block">
					<span className="sr-only">
						{t.instructorStudentsSearchFieldLabel}
					</span>
					<Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
					<Input
						id="student-search"
						value={query}
						onChange={(event) => setQuery(event.target.value)}
						placeholder={t.instructorStudentsSearchFieldPlaceholder}
						className="pl-9"
					/>
				</label>
				<Field>
					<FieldLabel className="sr-only">
						{t.instructorStudentsRoomFilterLabel}
					</FieldLabel>
					<NativeSelect
						value={roomId}
						onChange={(event) => setRoomId(event.target.value)}
						className="w-full"
					>
						<NativeSelectOption value="all">
							{t.instructorStudentsAllRoomsOptionLabel}
						</NativeSelectOption>
						{rooms.map((room) => (
							<NativeSelectOption key={room.id} value={room.id}>
								{room.name}
							</NativeSelectOption>
						))}
					</NativeSelect>
				</Field>
			</section>

			{visible.length ? (
				<div className="grid border-y border-border lg:grid-cols-[minmax(0,1.35fr)_minmax(18rem,0.65fr)]">
					<section
						aria-labelledby="student-list-title"
						className="lg:border-r lg:border-border"
					>
						<div className="flex items-center justify-between border-b border-border py-3 pr-4">
							<h2 id="student-list-title" className="font-semibold">
								{t.instructorStudentsListHeading}
							</h2>
							<span className="text-sm text-muted-foreground">
								{visible.length} {t.instructorStudentsResultsCountSuffix}
							</span>
						</div>
						<ul className="divide-y divide-border lg:pr-4">
							{visible.map((student) => {
								const complete = student.participations.filter(
									(item) => item.completedAt,
								).length;
								return (
									<li key={student.id}>
										<button
											type="button"
											onClick={() => setSelectedId(student.id)}
											className={cn(
												"grid w-full gap-2 px-3 py-4 text-left sm:grid-cols-[minmax(0,1fr)_7rem_7rem] sm:items-center",
												selected?.id === student.id && "bg-secondary",
											)}
										>
											<span className="min-w-0">
												<strong className="block truncate text-sm">
													{student.name}
												</strong>
												<span className="block truncate text-sm text-muted-foreground">
													{student.email}
												</span>
											</span>
											<span className="text-sm">
												{student.participations.length}{" "}
												{t.instructorStudentsRoomCountSuffix}
											</span>
											<span className="text-sm text-muted-foreground">
												{complete === student.participations.length
													? t.instructorStudentsCompletedStatusLabel
													: t.instructorStudentsInProgressStatusLabel}
											</span>
										</button>
									</li>
								);
							})}
						</ul>
					</section>
					{selected ? (
						<StudentDetail student={selected} translations={t} />
					) : null}
				</div>
			) : (
				<div className="border border-dashed border-border p-8 text-center">
					<p className="font-medium">{t.instructorStudentsEmptyStateTitle}</p>
					<p className="mt-1 text-sm text-muted-foreground">
						{t.instructorStudentsEmptyStateDescription}
					</p>
				</div>
			)}
		</div>
	);
}

function StudentDetail({
	student,
	translations,
}: {
	student: Student;
	translations: (typeof instructorStudentsPageDictionary)["en"];
}) {
	return (
		<aside
			aria-label={`${translations.instructorStudentsDetailPanelLabelPrefix} ${student.name}`}
			className="p-5 lg:p-6"
		>
			<p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
				{translations.instructorStudentsSelectedDetailLabel}
			</p>
			<h2 className="mt-2 text-xl font-semibold">{student.name}</h2>
			<p className="text-sm text-muted-foreground">{student.email}</p>
			<h3 className="mt-6 border-b border-border pb-2 text-sm font-semibold">
				{translations.instructorStudentsParticipationsHeading}
			</h3>
			<ul className="divide-y divide-border">
				{student.participations.map((item) => (
					<li key={item.rehearsalId} className="py-4">
						<p className="text-sm font-medium">{item.roomName}</p>
						<p className="mt-1 text-xs text-muted-foreground">
							{item.completedAt
								? `${translations.instructorStudentsCompletedDatePrefix} ${formatDate(item.completedAt)}`
								: item.startedAt
									? `${translations.instructorStudentsStartedDatePrefix} ${formatDate(item.startedAt)}`
									: translations.instructorStudentsNotStartedLabel}
						</p>
						<Button
							nativeButton={false}
							variant="link"
							className="mt-1 h-auto p-0 text-sm"
							render={
								<Link
									to="/instructor/$roomId/evidence"
									params={{ roomId: item.roomId }}
								/>
							}
						>
							{translations.instructorStudentsOpenEvidenceActionLabel}{" "}
							<ArrowUpRight className="size-3.5" />
						</Button>
					</li>
				))}
			</ul>
		</aside>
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
