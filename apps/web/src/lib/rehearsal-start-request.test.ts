import { describe, expect, it, vi } from "vitest";
import {
	REHEARSAL_START_REQUEST_ERROR,
	submitRehearsalStartRequest,
} from "./rehearsal-start-request";

describe("submitRehearsalStartRequest", () => {
	it.each(["accepted", "refused", "lost"] as const)(
		"refreshes after a %s response without retrying Start",
		async (outcome) => {
			const startRehearsal = vi.fn(async () => {
				if (outcome === "lost") throw new Error("response lost after commit");
				return { ok: outcome === "accepted" };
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
				startRehearsal: async () => ({ ok }),
				refreshRehearsalSnapshot: async () => {
					throw new Error("snapshot unavailable");
				},
				reloadRehearsalPage,
			});
			expect(reloadRehearsalPage).toHaveBeenCalledTimes(1);
		},
	);
});
