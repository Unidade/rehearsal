import { describe, expect, it, vi } from "vitest";
import { REHEARSAL_LIFECYCLE_STATE } from "@rehearsal/shared";
import { REHEARSAL_LIFECYCLE_HTTP_ERROR_CODE } from "@rehearsal/shared/contracts/rehearsal";
import type { HttpErrorResponse } from "@rehearsal/shared/contracts/http-error";
import {
	REHEARSAL_API_FAILURE_KIND,
	type RehearsalApiResult,
} from "@/lib/api-client";
import {
	REHEARSAL_START_REQUEST_ERROR,
	REHEARSAL_START_STUDENT_CONVERSATION_ALREADY_ACTIVE_ERROR,
	submitRehearsalStartRequest,
} from "./rehearsal-start-request";

const ACCEPTED_REHEARSAL_START: RehearsalApiResult<unknown> = {
	ok: true,
	data: null,
};

function refusedRehearsalStart(
	httpErrorResponse: HttpErrorResponse | null,
): RehearsalApiResult<unknown> {
	return {
		ok: false,
		failure: {
			kind: REHEARSAL_API_FAILURE_KIND.HTTP,
			status: 409,
			httpErrorResponse,
			message: httpErrorResponse?.message ?? "refused",
		},
	};
}

describe("submitRehearsalStartRequest", () => {
	it.each(["accepted", "refused", "lost"] as const)(
		"refreshes after a %s response without retrying Start",
		async (outcome) => {
			const startRehearsal = vi.fn(async () => {
				if (outcome === "lost") throw new Error("response lost after commit");
				return outcome === "accepted"
					? ACCEPTED_REHEARSAL_START
					: refusedRehearsalStart(null);
			});
			const refreshRehearsalSnapshot = vi.fn(async () => {});
			const reloadRehearsalPage = vi.fn();
			const error = await submitRehearsalStartRequest({
				startRehearsal,
				refreshRehearsalSnapshot,
				reloadRehearsalPage,
			});
			expect(error).toBe(
				outcome === "accepted" ? null : REHEARSAL_START_REQUEST_ERROR,
			);
			expect(startRehearsal).toHaveBeenCalledTimes(1);
			expect(refreshRehearsalSnapshot).toHaveBeenCalledTimes(1);
			expect(reloadRehearsalPage).not.toHaveBeenCalled();
		},
	);

	it.each([true, false])(
		"reloads rather than keeping an unconfirmed Ready snapshot (accepted: %s)",
		async (ok) => {
			const reloadRehearsalPage = vi.fn();
			await submitRehearsalStartRequest({
				startRehearsal: async () =>
					ok ? ACCEPTED_REHEARSAL_START : refusedRehearsalStart(null),
				refreshRehearsalSnapshot: async () => {
					throw new Error("snapshot unavailable");
				},
				reloadRehearsalPage,
			});
			expect(reloadRehearsalPage).toHaveBeenCalledTimes(1);
		},
	);

	it("explains that another conversation is still in progress", async () => {
		const error = await submitRehearsalStartRequest({
			startRehearsal: async () =>
				refusedRehearsalStart({
					code: REHEARSAL_LIFECYCLE_HTTP_ERROR_CODE.STUDENT_CONVERSATION_ALREADY_ACTIVE,
					message: "another of your Rehearsals is still in conversation",
					details: { activeRehearsalId: "active-rehearsal" },
				}),
			refreshRehearsalSnapshot: async () => {},
			reloadRehearsalPage: vi.fn(),
		});
		expect(error).toBe(
			REHEARSAL_START_STUDENT_CONVERSATION_ALREADY_ACTIVE_ERROR,
		);
	});

	it("keeps the generic message for other coded refusals", async () => {
		const error = await submitRehearsalStartRequest({
			startRehearsal: async () =>
				refusedRehearsalStart({
					code: REHEARSAL_LIFECYCLE_HTTP_ERROR_CODE.CANNOT_BE_STARTED_FROM_CURRENT_STATE,
					message: "only a Ready Rehearsal can be started",
					details: { currentState: REHEARSAL_LIFECYCLE_STATE.EXPIRED },
				}),
			refreshRehearsalSnapshot: async () => {},
			reloadRehearsalPage: vi.fn(),
		});
		expect(error).toBe(REHEARSAL_START_REQUEST_ERROR);
	});
});
