import {
	ROOM_COMMAND,
	ROOM_LIFECYCLE_STATE,
	type RoomLifecycleState,
} from "@rehearsal/shared";
import { useRouter } from "@tanstack/react-router";
import { Archive, CalendarClock, Copy, Send, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DateTimeInput } from "@/components/ui/datetime-input";
import {
	formatWallTimeInZone,
	resolveViewerTimeZone,
	wallTimeInZoneToInstant,
} from "@/lib/room-due-date";
import { cn } from "@/lib/utils";
import type { Room } from "@rehearsal/shared/contracts/room";
import {
	archiveRehearsalRoom,
	deleteRehearsalRoom,
	duplicateRehearsalRoom,
	extendRehearsalRoomDueDate,
	publishRehearsalRoom,
} from "@/api/rooms";
import { requireRehearsalApiData } from "@/lib/api-client";

export type RoomLifecycle = RoomLifecycleState;

export function roomLifecycle(room: Pick<Room, "lifecycleState">) {
	return room.lifecycleState;
}

/** Buckets Rooms under the lifecycle the API reported, for sectioned lists. */
export function groupRoomsByLifecycle<
	GroupedRoom extends Pick<Room, "lifecycleState">,
>(rooms: readonly GroupedRoom[]) {
	const groupedRooms = {
		[ROOM_LIFECYCLE_STATE.DRAFT]: [] as GroupedRoom[],
		[ROOM_LIFECYCLE_STATE.PUBLISHED]: [] as GroupedRoom[],
		[ROOM_LIFECYCLE_STATE.ARCHIVED]: [] as GroupedRoom[],
	} satisfies Record<RoomLifecycle, GroupedRoom[]>;
	for (const room of rooms) groupedRooms[room.lifecycleState].push(room);
	return groupedRooms;
}

const LIFECYCLE_LABEL = {
	[ROOM_LIFECYCLE_STATE.DRAFT]: "Rascunho",
	[ROOM_LIFECYCLE_STATE.PUBLISHED]: "Publicada",
	[ROOM_LIFECYCLE_STATE.ARCHIVED]: "Arquivada",
} satisfies Record<RoomLifecycle, string>;

/** Status uses a text label plus color — never color alone. */
const LIFECYCLE_STYLE = {
	[ROOM_LIFECYCLE_STATE.DRAFT]:
		"border-border bg-secondary text-secondary-foreground",
	[ROOM_LIFECYCLE_STATE.PUBLISHED]:
		"border-primary/25 bg-primary/10 text-primary",
	[ROOM_LIFECYCLE_STATE.ARCHIVED]:
		"border-border bg-muted text-muted-foreground",
} satisfies Record<RoomLifecycle, string>;

export function RoomLifecycleBadge({
	lifecycle,
}: {
	lifecycle: RoomLifecycle;
}) {
	return (
		<span
			className={cn(
				"inline-flex items-center rounded-md border px-2.5 py-0.5 text-xs font-medium",
				LIFECYCLE_STYLE[lifecycle],
			)}
		>
			{LIFECYCLE_LABEL[lifecycle]}
		</span>
	);
}

/** What permanent deletion removes, worded for the Room's current state. */
const DELETION_DESCRIPTION = {
	[ROOM_LIFECYCLE_STATE.DRAFT]:
		"Excluir remove permanentemente este rascunho. Esta ação não pode ser desfeita.",
	[ROOM_LIFECYCLE_STATE.PUBLISHED]:
		"Excluir remove permanentemente a sala, todas as práticas e todas as evidências. Esta ação não pode ser desfeita.",
	[ROOM_LIFECYCLE_STATE.ARCHIVED]:
		"Excluir remove permanentemente a sala, todas as práticas e todas as evidências. Esta ação não pode ser desfeita.",
} satisfies Record<RoomLifecycle, string>;

/**
 * Renders exactly the commands the API listed for this Room. The one-way
 * lifecycle — publish once, extend or archive while Published, delete only a
 * Draft or an Archived Room — is decided in Fastify, never re-derived here.
 */
export function RoomLifecycleControls({
	room,
}: {
	room: Pick<
		Room,
		| "id"
		| "lifecycleState"
		| "allowedCommands"
		| "dueAt"
		| "authoringTimezone"
		| "conversationDurationSeconds"
	>;
}) {
	const router = useRouter();
	const [lifecycleState, setLifecycleState] = useState(room.lifecycleState);
	const [allowedCommands, setAllowedCommands] = useState(room.allowedCommands);
	const [dueAt, setDueAt] = useState(room.dueAt);
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [deadlineAction, setDeadlineAction] = useState<
		"publish" | "extend" | null
	>(null);
	const [deadlineWallTime, setDeadlineWallTime] = useState("");
	/**
	 * Destructive steps confirm inline rather than through `window.confirm`:
	 * Chrome silently answers a suppressed dialog with `false`, which would drop
	 * the Instructor's click without a word.
	 */
	const [confirmation, setConfirmation] = useState<"archive" | "delete" | null>(
		null,
	);

	useEffect(() => {
		setLifecycleState(room.lifecycleState);
		setAllowedCommands(room.allowedCommands);
		setDueAt(room.dueAt);
	}, [room.allowedCommands, room.dueAt, room.lifecycleState]);

	async function run(action: () => Promise<void>) {
		setSaving(true);
		setError(null);
		try {
			await action();
			await router.invalidate();
		} catch (caught) {
			setError(
				caught instanceof Error
					? caught.message
					: "Não foi possível atualizar a sala. Tente novamente.",
			);
		} finally {
			setSaving(false);
		}
	}

	function openDeadlineAction(action: "publish" | "extend") {
		const timeZone = room.authoringTimezone ?? resolveViewerTimeZone();
		const suggestion =
			action === "extend" && dueAt
				? new Date(new Date(dueAt).getTime() + 604_800_000).toISOString()
				: (dueAt ?? new Date(Date.now() + 604_800_000).toISOString());
		setDeadlineWallTime(formatWallTimeInZone(suggestion, timeZone) ?? "");
		setDeadlineAction(action);
		setError(null);
	}

	function selectedDeadlineInstant() {
		return wallTimeInZoneToInstant(
			deadlineWallTime,
			room.authoringTimezone ?? resolveViewerTimeZone(),
		);
	}

	const isRoomCommandAllowed = (
		command: (typeof ROOM_COMMAND)[keyof typeof ROOM_COMMAND],
	) => allowedCommands.includes(command);

	return (
		<div className="flex flex-col items-start gap-1 lg:items-end">
			<div className="flex flex-wrap gap-1.5">
				{isRoomCommandAllowed(ROOM_COMMAND.PUBLISH) ? (
					<Button
						type="button"
						size="sm"
						variant="ghost"
						disabled={saving}
						onClick={() => openDeadlineAction("publish")}
					>
						<Send className="size-3.5" /> Publicar
					</Button>
				) : null}

				{isRoomCommandAllowed(ROOM_COMMAND.EXTEND_DUE_DATE) ? (
					<Button
						type="button"
						size="sm"
						variant="ghost"
						disabled={saving}
						onClick={() => openDeadlineAction("extend")}
					>
						<CalendarClock className="size-3.5" /> Estender prazo
					</Button>
				) : null}

				{isRoomCommandAllowed(ROOM_COMMAND.DUPLICATE) ? (
					<Button
						type="button"
						size="sm"
						variant="ghost"
						disabled={saving}
						onClick={() =>
							run(async () => {
								requireRehearsalApiData(await duplicateRehearsalRoom(room.id));
							})
						}
					>
						<Copy className="size-3.5" /> Duplicar
					</Button>
				) : null}

				<Button
					type="button"
					size="sm"
					variant="ghost"
					disabled={saving || !isRoomCommandAllowed(ROOM_COMMAND.ARCHIVE)}
					onClick={() => {
						setError(null);
						setConfirmation("archive");
					}}
				>
					<Archive className="size-3.5" /> Arquivar
				</Button>

				{isRoomCommandAllowed(ROOM_COMMAND.DELETE) ? (
					<Button
						type="button"
						size="sm"
						variant="ghost"
						className="text-destructive hover:text-destructive"
						disabled={saving}
						onClick={() => {
							setError(null);
							setConfirmation("delete");
						}}
					>
						<Trash2 className="size-3.5" /> Excluir
					</Button>
				) : null}
			</div>
			<ConfirmDialog
				open={confirmation !== null}
				onOpenChange={(open) => {
					if (!open) setConfirmation(null);
				}}
				pending={saving}
				error={error}
				title={confirmation === "archive" ? "Arquivar sala" : "Excluir sala"}
				description={
					confirmation === "archive"
						? "Arquivar é definitivo: nenhuma nova prática será aceita e as práticas em andamento ficam somente leitura."
						: DELETION_DESCRIPTION[lifecycleState]
				}
				confirmLabel={confirmation === "archive" ? "Arquivar" : "Excluir"}
				destructive={confirmation === "delete"}
				onConfirm={() =>
					run(async () => {
						if (confirmation === "archive") {
							const result = requireRehearsalApiData(
								await archiveRehearsalRoom(room.id),
							);
							setLifecycleState(result.lifecycleState);
							setAllowedCommands(result.allowedCommands);
						} else {
							requireRehearsalApiData(await deleteRehearsalRoom(room.id));
						}
						setConfirmation(null);
					})
				}
			/>
			<ConfirmDialog
				asForm
				open={deadlineAction !== null}
				onOpenChange={(open) => {
					if (!open) setDeadlineAction(null);
				}}
				pending={saving}
				error={error}
				destructive={false}
				title={
					deadlineAction === "publish" ? "Publicar sala" : "Estender prazo"
				}
				description={
					deadlineAction === "publish"
						? "Publicar abre a sala para os estudantes. Escolha o prazo de entrega."
						: "Escolha o novo prazo de entrega desta sala."
				}
				confirmLabel={deadlineAction === "publish" ? "Publicar" : "Estender"}
				onConfirm={() => {
					const chosenDueAt = selectedDeadlineInstant();
					if (!chosenDueAt) {
						setError("Informe uma data e hora válidas.");
						return;
					}
					run(async () => {
						if (deadlineAction === "publish") {
							const result = requireRehearsalApiData(
								await publishRehearsalRoom(room.id, {
									dueAt: chosenDueAt,
									authoringTimezone:
										room.authoringTimezone ?? resolveViewerTimeZone(),
									conversationDurationSeconds:
										room.conversationDurationSeconds ?? 600,
								}),
							);
							setLifecycleState(result.lifecycleState);
							setAllowedCommands(result.allowedCommands);
							setDueAt(result.dueAt);
						} else {
							const result = requireRehearsalApiData(
								await extendRehearsalRoomDueDate(room.id, {
									dueAt: chosenDueAt,
								}),
							);
							setDueAt(result.dueAt);
							setAllowedCommands(result.allowedCommands);
						}
						setDeadlineAction(null);
					});
				}}
			>
				<div className="mt-5">
					<label
						className="text-xs font-medium"
						htmlFor={`room-deadline-${room.id}`}
					>
						Prazo de entrega
					</label>
					<DateTimeInput
						id={`room-deadline-${room.id}`}
						value={deadlineWallTime}
						onChange={(event) => setDeadlineWallTime(event.target.value)}
						required
						className="mt-1.5"
					/>
					<p className="mt-1.5 text-xs text-muted-foreground">
						Fuso: {room.authoringTimezone ?? resolveViewerTimeZone()}
					</p>
				</div>
			</ConfirmDialog>
			{error ? (
				<p role="alert" className="text-xs text-destructive">
					{error}
				</p>
			) : null}
		</div>
	);
}
