import {
	ActivityResponseSchema,
	type ActivityResponseReviewCommand,
} from "@rehearsal/shared/contracts/activity-response";
import {
	type RehearsalReviewCommand,
	RehearsalReviewResultSchema,
	RoomEvidenceSchema,
} from "@rehearsal/shared/contracts/review";
import { requestRehearsalApi } from "@/lib/api-client";

const instructorRoomPath = (roomId: string) =>
	`/api/instructor/rooms/${encodeURIComponent(roomId)}` as const;

/** Everything an Instructor grades a Room on, one entry per Rehearsal. */
export function getRoomEvidence(roomId: string, signal?: AbortSignal) {
	return requestRehearsalApi({
		path: `${instructorRoomPath(roomId)}/evidence`,
		responseSchema: RoomEvidenceSchema,
		signal,
	});
}

export function reviewRehearsal(
	roomId: string,
	rehearsalId: string,
	command: RehearsalReviewCommand,
) {
	return requestRehearsalApi({
		method: "PUT",
		path: `${instructorRoomPath(roomId)}/rehearsals/${encodeURIComponent(rehearsalId)}/review`,
		body: command,
		responseSchema: RehearsalReviewResultSchema,
	});
}

export function reviewActivityResponse(
	roomId: string,
	activityResponseId: string,
	command: ActivityResponseReviewCommand,
) {
	return requestRehearsalApi({
		method: "PUT",
		path: `${instructorRoomPath(roomId)}/activity-responses/${encodeURIComponent(activityResponseId)}/review`,
		body: command,
		responseSchema: ActivityResponseSchema,
	});
}
