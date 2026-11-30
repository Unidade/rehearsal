import {
	ArchivedRoomSchema,
	type RoomDeletionCommand,
	type RoomDueDateExtensionCommand,
	RoomListSchema,
	type RoomPublicationCommand,
	RoomSchema,
} from "@rehearsal/shared/contracts/room";
import { ScenarioResultSchema } from "@rehearsal/shared/contracts/scenario";
import { requestRehearsalApi } from "@/lib/api-client";

const roomPath = (roomId: string) =>
	`/api/rooms/${encodeURIComponent(roomId)}` as const;

export function listRehearsalRooms(signal?: AbortSignal) {
	return requestRehearsalApi({
		path: "/api/rooms",
		responseSchema: RoomListSchema,
		signal,
	});
}

export function publishRehearsalRoom(
	roomId: string,
	command: RoomPublicationCommand,
) {
	return requestRehearsalApi({
		method: "POST",
		path: `${roomPath(roomId)}/publication`,
		body: command,
		responseSchema: RoomSchema,
	});
}

export function extendRehearsalRoomDueDate(
	roomId: string,
	command: RoomDueDateExtensionCommand,
) {
	return requestRehearsalApi({
		method: "POST",
		path: `${roomPath(roomId)}/due-date-extensions`,
		body: command,
		responseSchema: RoomSchema,
	});
}

export function archiveRehearsalRoom(roomId: string) {
	return requestRehearsalApi({
		method: "POST",
		path: `${roomPath(roomId)}/archival`,
		responseSchema: ArchivedRoomSchema,
	});
}

/** Duplication always yields a new Draft, so it answers with a Scenario result. */
export function duplicateRehearsalRoom(roomId: string) {
	return requestRehearsalApi({
		method: "POST",
		path: `${roomPath(roomId)}/duplicates`,
		responseSchema: ScenarioResultSchema,
	});
}

/**
 * Permanently removes a Draft, or an Archived Room with its Rehearsals and
 * their Evidence. The browser warns about Evidence loss before calling this.
 */
export function deleteRehearsalRoom(roomId: string) {
	return requestRehearsalApi({
		method: "DELETE",
		path: roomPath(roomId),
		body: { confirmPermanentDataLoss: true } satisfies RoomDeletionCommand,
		responseSchema: RoomSchema,
	});
}
