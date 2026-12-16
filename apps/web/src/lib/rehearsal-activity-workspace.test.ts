import {
	ACTIVITY_TYPE,
	ANSWER_TYPE,
	type ActivityAnswer,
	FEEDBACK_SOURCE,
	REHEARSAL_LIFECYCLE_STATE,
	SUBMISSION_JUDGMENT,
} from "@rehearsal/shared";
import type { ActivityResponse } from "@rehearsal/shared/contracts/activity-response";
import {
	REHEARSAL_LIFECYCLE_HTTP_ERROR_CODE,
	type RehearsalFinalizationCommand,
	type RehearsalFinalizationResult,
} from "@rehearsal/shared/contracts/rehearsal";
import { describe, expect, it, vi } from "vitest";
import type { RehearsalWorkspace } from "@/api/rehearsals";
import {
	REHEARSAL_API_FAILURE_KIND,
	REHEARSAL_API_NETWORK_FAILURE_MESSAGE,
	type RehearsalApiResult,
} from "@/lib/api-client";
import {
	buildRehearsalActivityDraftStorageKey,
	createRehearsalActivityWorkspace,
	REHEARSAL_ACTIVITY_DRAFT_STATUS,
	REHEARSAL_ACTIVITY_FINALIZATION_PHASE,
	type RehearsalActivityWorkspaceInputs,
} from "./rehearsal-activity-workspace";

type Deferred<Value> = {
	resolve: (value: Value) => void;
	reject: (error: Error) => void;
};

const TEST_ACTIVITIES: RehearsalWorkspace["activities"] = [
	{
		id: "activity-essay",
		required: true,
		title: "Essay",
		type: ACTIVITY_TYPE.FREE_TEXT,
		configuration: { prompt: "Explain the requirement." },
	},
	{
		id: "activity-choice",
		required: true,
		title: "Choice",
		type: ACTIVITY_TYPE.SINGLE_CHOICE,
		configuration: {
			prompt: "Pick one.",
			options: [
				{ id: "option-a", label: "A" },
				{ id: "option-b", label: "B" },
			],
		},
	},
	{
		id: "activity-optional",
		required: false,
		title: "Optional",
		type: ACTIVITY_TYPE.FREE_TEXT,
		configuration: { prompt: "Anything else?" },
	},
];
const ESSAY = "activity-essay";
const CHOICE = "activity-choice";
const OPTIONAL = "activity-optional";
const REHEARSAL_ID = "rehearsal-1";
const STORAGE_KEY = buildRehearsalActivityDraftStorageKey(REHEARSAL_ID);

const EDITABLE_INPUTS: RehearsalActivityWorkspaceInputs = {
	activities: TEST_ACTIVITIES,
	rehearsalReadOnly: false,
	activityResponseEditingAllowed: true,
};
const READ_ONLY_INPUTS: RehearsalActivityWorkspaceInputs = {
	activities: TEST_ACTIVITIES,
	rehearsalReadOnly: true,
	activityResponseEditingAllowed: false,
};

let revisionCounter = 0;
function buildActivityResponse(
	activityId: string,
	answer: ActivityAnswer,
	feedback: ActivityResponse["feedback"] = null,
): ActivityResponse {
	revisionCounter += 1;
	return {
		id: `response-${activityId}`,
		activityId,
		rehearsalId: REHEARSAL_ID,
		answer,
		feedback,
		revision: revisionCounter,
		savedAt: new Date(
			Date.UTC(2026, 0, 1, 0, 0, revisionCounter),
		).toISOString(),
	};
}

const freeText = (value: string): ActivityAnswer => ({
	type: ANSWER_TYPE.FREE_TEXT,
	value,
});
const singleChoice = (optionId: string): ActivityAnswer => ({
	type: ANSWER_TYPE.SINGLE_CHOICE,
	optionId,
});

/** A `sessionStorage` stand-in that can refuse reads or writes. */
class TestDraftStorage {
	readonly items = new Map<string, string>();
	refuseReads = false;
	refuseWrites = false;
	get length() {
		return this.items.size;
	}
	clear() {
		this.items.clear();
	}
	getItem(key: string) {
		if (this.refuseReads) throw new Error("SecurityError");
		return this.items.get(key) ?? null;
	}
	key(index: number) {
		return [...this.items.keys()][index] ?? null;
	}
	removeItem(key: string) {
		this.items.delete(key);
	}
	setItem(key: string, value: string) {
		if (this.refuseWrites) throw new Error("QuotaExceededError");
		this.items.set(key, value);
	}
}

const finalizationResult: RehearsalFinalizationResult = {
	id: REHEARSAL_ID,
	lifecycleState: REHEARSAL_LIFECYCLE_STATE.COMPLETED,
	completedAt: "2026-01-01T00:10:00.000Z",
};

function ok<Data>(data: Data): RehearsalApiResult<Data> {
	return { ok: true, data };
}

function createTestActivityWorkspace({
	storage = new TestDraftStorage() as TestDraftStorage | null,
	responses = [] as ActivityResponse[],
	inputs = EDITABLE_INPUTS,
} = {}) {
	const finalizations: Array<
		Deferred<RehearsalApiResult<RehearsalFinalizationResult>> & {
			command: RehearsalFinalizationCommand;
		}
	> = [];
	const reloadRehearsalWorkspace = vi.fn();
	const workspace = createRehearsalActivityWorkspace({
		rehearsalId: REHEARSAL_ID,
		draftStorage: storage,
		finalizeRehearsal: (command) =>
			new Promise((resolve, reject) =>
				finalizations.push({ resolve, reject, command }),
			),
		reloadRehearsalWorkspace,
	});
	workspace.mergeRehearsalSnapshotActivityResponses(responses);
	workspace.updateInputs(inputs);
	return {
		workspace,
		storage,
		finalizations,
		reloadRehearsalWorkspace,
		entry: (activityId: string) => workspace.getSnapshot().entries[activityId],
	};
}

function answerRequiredActivities(
	workspace: ReturnType<typeof createTestActivityWorkspace>["workspace"],
) {
	workspace.updateActivityDraft(ESSAY, "Because");
	workspace.updateActivityDraft(CHOICE, "option-b");
}

const settleMicrotasks = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("Rehearsal Activity drafts", () => {
	it("keeps edits in this tab's storage and sends nothing", () => {
		const { workspace, storage, finalizations, entry } =
			createTestActivityWorkspace();
		workspace.updateActivityDraft(ESSAY, "Typed answer");
		workspace.updateActivityDraft(CHOICE, "option-a");

		expect(finalizations).toHaveLength(0);
		expect(entry(ESSAY)).toMatchObject({
			draftValue: "Typed answer",
			status: REHEARSAL_ACTIVITY_DRAFT_STATUS.STORED_ON_DEVICE,
		});
		expect(JSON.parse(storage?.items.get(STORAGE_KEY) ?? "null")).toEqual({
			version: 1,
			drafts: { [ESSAY]: "Typed answer", [CHOICE]: "option-a" },
		});
		expect(workspace.getSnapshot().answeredActivityCount).toBe(2);
	});

	it("restores the drafts of the same Rehearsal after a reload", () => {
		const storage = new TestDraftStorage();
		const before = createTestActivityWorkspace({ storage });
		before.workspace.updateActivityDraft(ESSAY, "Survives F5");
		before.workspace.updateActivityDraft(CHOICE, "option-b");

		const after = createTestActivityWorkspace({ storage });
		expect(after.entry(ESSAY)?.draftValue).toBe("Survives F5");
		expect(after.entry(CHOICE)?.draftValue).toBe("option-b");
	});

	it("never restores another Rehearsal's drafts", () => {
		const storage = new TestDraftStorage();
		storage.setItem(
			buildRehearsalActivityDraftStorageKey("rehearsal-other"),
			JSON.stringify({ version: 1, drafts: { [ESSAY]: "Elsewhere" } }),
		);
		const { entry } = createTestActivityWorkspace({ storage });
		expect(entry(ESSAY)?.draftValue).toBe("");
	});

	it("ignores damaged storage and options the Room no longer offers", () => {
		const damaged = new TestDraftStorage();
		damaged.setItem(STORAGE_KEY, "{not json");
		expect(
			createTestActivityWorkspace({ storage: damaged }).entry(ESSAY)
				?.draftValue,
		).toBe("");

		const stale = new TestDraftStorage();
		stale.setItem(
			STORAGE_KEY,
			JSON.stringify({
				version: 1,
				drafts: { [CHOICE]: "option-gone", "activity-gone": "x" },
			}),
		);
		const { entry, workspace } = createTestActivityWorkspace({
			storage: stale,
		});
		expect(entry(CHOICE)?.draftValue).toBe("");
		expect(workspace.getSnapshot().draftStorageAvailable).toBe(true);
	});

	it("validates only current tab answers while editing", () => {
		const { workspace, entry } = createTestActivityWorkspace({
			responses: [buildActivityResponse(ESSAY, freeText("Earlier"))],
		});
		expect(entry(ESSAY)?.draftValue).toBe("");
		workspace.updateActivityDraft(ESSAY, "New");
		workspace.updateActivityDraft(ESSAY, "   ");
		workspace.finalizeRehearsal();
		expect(workspace.getSnapshot().missingActivityIds).toContain(ESSAY);
	});

	it("keeps working in the page when storage refuses writes", () => {
		const storage = new TestDraftStorage();
		storage.refuseWrites = true;
		const { workspace, entry } = createTestActivityWorkspace({ storage });
		workspace.updateActivityDraft(ESSAY, "Only here");
		expect(entry(ESSAY)).toMatchObject({
			draftValue: "Only here",
			status: REHEARSAL_ACTIVITY_DRAFT_STATUS.PAGE_ONLY,
		});
		expect(workspace.getSnapshot().draftStorageAvailable).toBe(false);
		expect(workspace.hasActivityDraftsOnlyInPage()).toBe(true);

		storage.refuseWrites = false;
		workspace.updateActivityDraft(CHOICE, "option-a");
		expect(workspace.getSnapshot().draftStorageAvailable).toBe(true);
		expect(entry(ESSAY)?.status).toBe(
			REHEARSAL_ACTIVITY_DRAFT_STATUS.STORED_ON_DEVICE,
		);
	});

	it("reports blocked or missing storage instead of failing", () => {
		const blocked = new TestDraftStorage();
		blocked.refuseReads = true;
		expect(
			createTestActivityWorkspace({ storage: blocked }).workspace.getSnapshot()
				.draftStorageAvailable,
		).toBe(false);

		const { workspace, entry } = createTestActivityWorkspace({ storage: null });
		workspace.updateActivityDraft(ESSAY, "Still editable");
		expect(entry(ESSAY)?.status).toBe(
			REHEARSAL_ACTIVITY_DRAFT_STATUS.PAGE_ONLY,
		);
	});

	it("keeps untouched entries and lists identical across edits", () => {
		const { workspace } = createTestActivityWorkspace();
		const before = workspace.getSnapshot();
		workspace.updateActivityDraft(OPTIONAL, "Only this one changes");
		const after = workspace.getSnapshot();
		expect(after.entries[CHOICE]).toBe(before.entries[CHOICE]);
		expect(after.entries[OPTIONAL]).not.toBe(before.entries[OPTIONAL]);
		expect(after.missingActivityIds).toBe(before.missingActivityIds);
		expect(after.unansweredRequiredActivityIds).toBe(
			before.unansweredRequiredActivityIds,
		);
	});
});

describe("Rehearsal Activity read-only view", () => {
	const instructorFeedback = {
		source: FEEDBACK_SOURCE.INSTRUCTOR,
		judgment: SUBMISSION_JUDGMENT.PARTIAL,
		message: "Mention the exceptions.",
		reviewerId: "instructor-1",
		assessedAt: "2026-01-02T00:00:00.000Z",
	};

	it("shows the API's answers and feedback and discards stored drafts", () => {
		const storage = new TestDraftStorage();
		storage.setItem(
			STORAGE_KEY,
			JSON.stringify({ version: 1, drafts: { [ESSAY]: "Stale draft" } }),
		);
		const { workspace, entry } = createTestActivityWorkspace({
			storage,
			inputs: READ_ONLY_INPUTS,
			responses: [
				buildActivityResponse(
					ESSAY,
					freeText("Final essay"),
					instructorFeedback,
				),
			],
		});
		expect(storage.items.has(STORAGE_KEY)).toBe(false);
		expect(entry(ESSAY)).toMatchObject({
			draftValue: "Final essay",
			feedback: { message: "Mention the exceptions." },
		});
		expect(workspace.getSnapshot().editingLocked).toBe(true);
		workspace.updateActivityDraft(ESSAY, "Too late");
		expect(entry(ESSAY)?.draftValue).toBe("Final essay");
	});

	it("never lets a stale read of the same revision hide feedback", () => {
		const { workspace, entry } = createTestActivityWorkspace({
			inputs: READ_ONLY_INPUTS,
		});
		const essay = buildActivityResponse(ESSAY, freeText("Essay"));
		workspace.mergeRehearsalSnapshotActivityResponses([
			{ ...essay, feedback: instructorFeedback },
		]);
		workspace.mergeRehearsalSnapshotActivityResponses([essay]);
		expect(entry(ESSAY)?.feedback?.message).toBe("Mention the exceptions.");
	});
});

describe("Rehearsal Activity finalization", () => {
	it("refuses before confirmation while a required Activity is unanswered", () => {
		const { workspace, finalizations } = createTestActivityWorkspace();
		workspace.updateActivityDraft(ESSAY, "Only the essay");
		workspace.finalizeRehearsal();
		expect(workspace.getSnapshot()).toMatchObject({
			finalizationPhase: REHEARSAL_ACTIVITY_FINALIZATION_PHASE.IDLE,
			missingActivityIds: [CHOICE],
		});
		expect(finalizations).toHaveLength(0);

		workspace.updateActivityDraft(CHOICE, "option-a");
		expect(workspace.getSnapshot().missingActivityIds).toEqual([]);
	});

	it("always asks for confirmation and allows cancellation without sending", () => {
		const { workspace, finalizations } = createTestActivityWorkspace();
		answerRequiredActivities(workspace);
		workspace.finalizeRehearsal();
		expect(workspace.getSnapshot()).toMatchObject({
			finalizationPhase:
				REHEARSAL_ACTIVITY_FINALIZATION_PHASE.AWAITING_CONFIRMATION,
			editingLocked: true,
		});
		expect(finalizations).toHaveLength(0);

		workspace.cancelRehearsalFinalization();
		expect(workspace.getSnapshot()).toMatchObject({
			finalizationPhase: REHEARSAL_ACTIVITY_FINALIZATION_PHASE.IDLE,
			editingLocked: false,
		});
		expect(finalizations).toHaveLength(0);
	});

	it("submits only valid local answers and ignores repeated confirmation", () => {
		const { workspace, finalizations } = createTestActivityWorkspace();
		workspace.updateActivityDraft(CHOICE, "option-a");
		workspace.updateActivityDraft(ESSAY, "  Padded  ");
		workspace.updateActivityDraft(OPTIONAL, "   ");
		workspace.finalizeRehearsal();
		void workspace.confirmRehearsalFinalization();
		void workspace.confirmRehearsalFinalization();

		expect(finalizations).toHaveLength(1);
		expect(finalizations[0]?.command).toEqual({
			confirmConversationEnd: true,
			answers: [
				{
					activityId: ESSAY,
					answer: freeText("Padded"),
				},
				{
					activityId: CHOICE,
					answer: singleChoice("option-a"),
				},
			],
		});
	});

	it("clears the stored drafts once Finalize succeeds", async () => {
		const { workspace, storage, finalizations, reloadRehearsalWorkspace } =
			createTestActivityWorkspace();
		answerRequiredActivities(workspace);
		workspace.finalizeRehearsal();
		void workspace.confirmRehearsalFinalization();
		expect(workspace.getSnapshot().finalizationPhase).toBe(
			REHEARSAL_ACTIVITY_FINALIZATION_PHASE.FINALIZING,
		);
		workspace.updateActivityDraft(ESSAY, "Too late");

		finalizations[0]?.resolve(ok(finalizationResult));
		await settleMicrotasks();
		expect(workspace.getSnapshot()).toMatchObject({
			finalizationPhase: REHEARSAL_ACTIVITY_FINALIZATION_PHASE.FINALIZED,
			editingLocked: true,
		});
		expect(storage?.items.has(STORAGE_KEY)).toBe(false);
		expect(reloadRehearsalWorkspace).toHaveBeenCalledTimes(1);
	});

	it("keeps the drafts and maps missing Activities when the API refuses", async () => {
		const { workspace, storage, finalizations, entry } =
			createTestActivityWorkspace();
		answerRequiredActivities(workspace);
		workspace.finalizeRehearsal();
		void workspace.confirmRehearsalFinalization();
		finalizations[0]?.resolve({
			ok: false,
			failure: {
				kind: REHEARSAL_API_FAILURE_KIND.HTTP,
				status: 409,
				message: "missing",
				httpErrorResponse: {
					code: REHEARSAL_LIFECYCLE_HTTP_ERROR_CODE.REQUIRED_ACTIVITY_RESPONSES_MISSING,
					message: "missing",
					details: { missingActivityIds: [CHOICE] },
				},
			},
		});
		await settleMicrotasks();
		expect(workspace.getSnapshot()).toMatchObject({
			finalizationPhase: REHEARSAL_ACTIVITY_FINALIZATION_PHASE.IDLE,
			editingLocked: false,
			missingActivityIds: [CHOICE],
			finalizationError: null,
		});
		expect(entry(ESSAY)?.draftValue).toBe("Because");
		expect(storage?.items.has(STORAGE_KEY)).toBe(true);
	});

	it("keeps the drafts and reloads when a Finalize answer is lost", async () => {
		const { workspace, storage, finalizations, reloadRehearsalWorkspace } =
			createTestActivityWorkspace();
		answerRequiredActivities(workspace);
		workspace.finalizeRehearsal();
		void workspace.confirmRehearsalFinalization();
		finalizations[0]?.resolve({
			ok: false,
			failure: {
				kind: REHEARSAL_API_FAILURE_KIND.NETWORK,
				message: REHEARSAL_API_NETWORK_FAILURE_MESSAGE,
			},
		});
		await settleMicrotasks();
		expect(workspace.getSnapshot()).toMatchObject({
			finalizationPhase: REHEARSAL_ACTIVITY_FINALIZATION_PHASE.IDLE,
			finalizationError: REHEARSAL_API_NETWORK_FAILURE_MESSAGE,
		});
		expect(storage?.items.has(STORAGE_KEY)).toBe(true);
		expect(reloadRehearsalWorkspace).toHaveBeenCalledTimes(1);
	});

	it("does nothing while editing is not allowed", () => {
		const { workspace, finalizations } = createTestActivityWorkspace({
			inputs: { ...EDITABLE_INPUTS, activityResponseEditingAllowed: false },
		});
		workspace.finalizeRehearsal();
		void workspace.confirmRehearsalFinalization();
		expect(workspace.getSnapshot().finalizationPhase).toBe(
			REHEARSAL_ACTIVITY_FINALIZATION_PHASE.IDLE,
		);
		expect(finalizations).toHaveLength(0);
	});
});
