import {
	ACTIVITY_TYPE,
	ANSWER_TYPE,
	type ActivityAnswer,
	FEEDBACK_SOURCE,
	REHEARSAL_LIFECYCLE_STATE,
	SUBMISSION_JUDGMENT,
} from "@rehearsal/shared";
import type {
	ActivityResponse,
	ActivityResponseSaveCommand,
} from "@rehearsal/shared/contracts/activity-response";
import {
	REHEARSAL_LIFECYCLE_HTTP_ERROR_CODE,
	type RehearsalFinalizationCommand,
	type RehearsalFinalizationResult,
} from "@rehearsal/shared/contracts/rehearsal";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RehearsalWorkspace } from "@/api/rehearsals";
import {
	REHEARSAL_API_FAILURE_KIND,
	REHEARSAL_API_NETWORK_FAILURE_MESSAGE,
	type RehearsalApiResult,
} from "@/lib/api-client";
import {
	createRehearsalActivityWorkspace,
	REHEARSAL_ACTIVITY_AUTOSAVE_DELAY_MS,
	REHEARSAL_ACTIVITY_AUTOSAVE_STATUS,
	REHEARSAL_ACTIVITY_DRAFT_STATUS,
	REHEARSAL_ACTIVITY_FINALIZATION_BLOCKER,
	REHEARSAL_ACTIVITY_FINALIZATION_PHASE,
	REHEARSAL_ACTIVITY_RESPONSES_LOAD_STATUS,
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
];
const ESSAY = "activity-essay";
const CHOICE = "activity-choice";

let savedAtCounter = 0;
function buildActivityResponse(
	activityId: string,
	answer: ActivityAnswer,
): ActivityResponse {
	savedAtCounter += 1;
	return {
		id: `response-${activityId}`,
		activityId,
		rehearsalId: "rehearsal-1",
		answer,
		feedback: null,
		revision: savedAtCounter,
		savedAt: new Date(Date.UTC(2026, 0, 1, 0, 0, savedAtCounter)).toISOString(),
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

function ok<Data>(data: Data): RehearsalApiResult<Data> {
	return { ok: true, data };
}

function createControlledActivityWorkspace({
	finalizationRequiresConversationEndConfirmation = false,
	autosaveDelayMs = REHEARSAL_ACTIVITY_AUTOSAVE_DELAY_MS,
} = {}) {
	const listings: Array<
		Deferred<RehearsalApiResult<ActivityResponse[]>> & { signal: AbortSignal }
	> = [];
	const saves: Array<
		Deferred<RehearsalApiResult<ActivityResponse>> & {
			command: ActivityResponseSaveCommand;
		}
	> = [];
	const finalizations: Array<
		Deferred<RehearsalApiResult<RehearsalFinalizationResult>> & {
			command: RehearsalFinalizationCommand;
		}
	> = [];
	const reloadRehearsalWorkspace = vi.fn();
	const workspace = createRehearsalActivityWorkspace({
		listActivityResponses: (signal) =>
			new Promise((resolve, reject) => {
				listings.push({ resolve, reject, signal });
				signal.addEventListener("abort", () => reject(signal.reason));
			}),
		saveActivityResponse: (command) =>
			new Promise((resolve, reject) =>
				saves.push({ resolve, reject, command }),
			),
		finalizeRehearsal: (command) =>
			new Promise((resolve, reject) =>
				finalizations.push({ resolve, reject, command }),
			),
		reloadRehearsalWorkspace,
		autosaveDelayMs,
	});
	workspace.updateInputs({
		activities: TEST_ACTIVITIES,
		activityResponseEditingAllowed: true,
		finalizationRequiresConversationEndConfirmation,
	});
	workspace.connect();
	return {
		workspace,
		listings,
		saves,
		finalizations,
		reloadRehearsalWorkspace,
		entry: (activityId: string) => workspace.getSnapshot().entries[activityId],
	};
}

async function createLoadedActivityWorkspace(
	responses: ActivityResponse[] = [],
	options?: Parameters<typeof createControlledActivityWorkspace>[0],
) {
	const controlled = createControlledActivityWorkspace(options);
	controlled.listings[0]?.resolve(ok(responses));
	await settleMicrotasks();
	return controlled;
}

const settleMicrotasks = () => new Promise((resolve) => setTimeout(resolve, 0));

const finalizationResult: RehearsalFinalizationResult = {
	id: "rehearsal-1",
	lifecycleState: REHEARSAL_LIFECYCLE_STATE.COMPLETED,
	completedAt: "2026-01-01T00:10:00.000Z",
};

describe("Rehearsal Activity workspace saves", () => {
	it.each([
		["first-started first", [0, 1]],
		["last-started first", [1, 0]],
	])(
		"saves two Activities independently when they complete %s",
		async (_, completionOrder) => {
			const { workspace, saves, entry } = await createLoadedActivityWorkspace();
			workspace.updateActivityDraft(ESSAY, "Because");
			workspace.flushActivityDraftAutosave(ESSAY);
			workspace.updateActivityDraft(CHOICE, "option-b");
			expect(saves).toHaveLength(2);

			const [firstIndex, secondIndex] = completionOrder as [number, number];
			const first = saves[firstIndex];
			first?.resolve(
				ok(
					buildActivityResponse(first.command.activityId, first.command.answer),
				),
			);
			await settleMicrotasks();
			const second = saves[secondIndex];
			if (!first || !second) throw new Error("missing saves");
			expect(entry(first.command.activityId)?.status).toBe(
				REHEARSAL_ACTIVITY_DRAFT_STATUS.SAVED,
			);
			expect(entry(second.command.activityId)?.status).toBe(
				REHEARSAL_ACTIVITY_DRAFT_STATUS.SAVING,
			);

			second.resolve(
				ok(
					buildActivityResponse(
						second.command.activityId,
						second.command.answer,
					),
				),
			);
			await settleMicrotasks();
			expect(entry(ESSAY)?.status).toBe(REHEARSAL_ACTIVITY_DRAFT_STATUS.SAVED);
			expect(entry(CHOICE)?.status).toBe(REHEARSAL_ACTIVITY_DRAFT_STATUS.SAVED);
			expect(workspace.getSnapshot().persistedResponseCount).toBe(2);
		},
	);

	it("queues an overlapping save and sends the newest draft after it", async () => {
		const { workspace, saves, entry } = await createLoadedActivityWorkspace();
		workspace.updateActivityDraft(ESSAY, "First");
		workspace.flushActivityDraftAutosave(ESSAY);
		workspace.updateActivityDraft(ESSAY, "Second");
		workspace.flushActivityDraftAutosave(ESSAY);
		workspace.updateActivityDraft(ESSAY, "Third");
		workspace.flushActivityDraftAutosave(ESSAY);
		expect(saves).toHaveLength(1);
		expect(saves[0]?.command.answer).toEqual(freeText("First"));

		const firstResponse = buildActivityResponse(ESSAY, freeText("First"));
		saves[0]?.resolve(ok(firstResponse));
		await settleMicrotasks();
		expect(saves).toHaveLength(2);
		expect(saves[1]?.command).toMatchObject({
			answer: freeText("Third"),
			expectedRevision: firstResponse.revision,
		});
		expect(entry(ESSAY)?.status).toBe(REHEARSAL_ACTIVITY_DRAFT_STATUS.SAVING);
	});

	it("keeps an edit made during a save and saves it next", async () => {
		const { workspace, saves, entry } = await createLoadedActivityWorkspace();
		workspace.updateActivityDraft(ESSAY, "Submitted");
		workspace.flushActivityDraftAutosave(ESSAY);
		workspace.updateActivityDraft(ESSAY, "Submitted and extended");
		const submitted = buildActivityResponse(ESSAY, freeText("Submitted"));
		saves[0]?.resolve(ok(submitted));
		await settleMicrotasks();

		expect(entry(ESSAY)).toMatchObject({
			draftValue: "Submitted and extended",
			status: REHEARSAL_ACTIVITY_DRAFT_STATUS.SAVE_SCHEDULED,
		});
		workspace.flushActivityDraftAutosave(ESSAY);
		expect(saves[1]?.command).toMatchObject({
			answer: freeText("Submitted and extended"),
			expectedRevision: submitted.revision,
		});
	});

	it("saves a return to the original choice while its replacement is in flight", async () => {
		const original = singleChoice("option-a");
		const { workspace, saves, entry } = await createLoadedActivityWorkspace([
			buildActivityResponse(CHOICE, original),
		]);
		workspace.updateActivityDraft(CHOICE, "option-b");
		workspace.updateActivityDraft(CHOICE, "option-a");
		const replacement = buildActivityResponse(CHOICE, singleChoice("option-b"));
		saves[0]?.resolve(ok(replacement));
		await settleMicrotasks();
		expect(saves[1]?.command).toMatchObject({
			answer: original,
			expectedRevision: replacement.revision,
		});
		saves[1]?.resolve(ok(buildActivityResponse(CHOICE, original)));
		await settleMicrotasks();
		expect(entry(CHOICE)?.status).toBe(REHEARSAL_ACTIVITY_DRAFT_STATUS.SAVED);
	});

	it("compares free text the way the API stores it", async () => {
		const { workspace, saves, entry } = await createLoadedActivityWorkspace();
		workspace.updateActivityDraft(ESSAY, "  Padded  ");
		workspace.flushActivityDraftAutosave(ESSAY);
		expect(saves[0]?.command.answer).toEqual(freeText("Padded"));
		saves[0]?.resolve(ok(buildActivityResponse(ESSAY, freeText("Padded"))));
		await settleMicrotasks();
		expect(entry(ESSAY)?.status).toBe(REHEARSAL_ACTIVITY_DRAFT_STATUS.SAVED);
	});

	it("retains the draft after a failed save and recovers on retry", async () => {
		const { workspace, saves, entry } = await createLoadedActivityWorkspace();
		workspace.updateActivityDraft(ESSAY, "Keep me");
		workspace.flushActivityDraftAutosave(ESSAY);
		saves[0]?.resolve({
			ok: false,
			failure: {
				kind: REHEARSAL_API_FAILURE_KIND.NETWORK,
				message: REHEARSAL_API_NETWORK_FAILURE_MESSAGE,
			},
		});
		await settleMicrotasks();
		expect(entry(ESSAY)).toMatchObject({
			draftValue: "Keep me",
			status: REHEARSAL_ACTIVITY_DRAFT_STATUS.SAVE_FAILED,
			saveError: REHEARSAL_API_NETWORK_FAILURE_MESSAGE,
		});
		expect(workspace.getSnapshot().autosaveStatus).toBe(
			REHEARSAL_ACTIVITY_AUTOSAVE_STATUS.SAVE_FAILED,
		);
		expect(workspace.hasUnsettledActivityDrafts()).toBe(true);

		workspace.retryActivityResponseSaves();
		expect(saves[1]?.command.answer).toEqual(freeText("Keep me"));
		expect(entry(ESSAY)?.saveError).toBeNull();
		saves[1]?.resolve(ok(buildActivityResponse(ESSAY, freeText("Keep me"))));
		await settleMicrotasks();
		expect(entry(ESSAY)?.status).toBe(REHEARSAL_ACTIVITY_DRAFT_STATUS.SAVED);
		expect(workspace.getSnapshot().autosaveStatus).toBe(
			REHEARSAL_ACTIVITY_AUTOSAVE_STATUS.SAVED,
		);
	});

	it("distinguishes an absent Response from an empty draft", async () => {
		const { workspace, entry } = await createLoadedActivityWorkspace([
			buildActivityResponse(CHOICE, singleChoice("option-a")),
		]);
		expect(entry(ESSAY)?.status).toBe(
			REHEARSAL_ACTIVITY_DRAFT_STATUS.UNANSWERED,
		);
		workspace.updateActivityDraft(ESSAY, "   ");
		expect(entry(ESSAY)?.status).toBe(
			REHEARSAL_ACTIVITY_DRAFT_STATUS.UNANSWERED,
		);
		expect(entry(CHOICE)?.status).toBe(REHEARSAL_ACTIVITY_DRAFT_STATUS.SAVED);
	});
});

describe("Rehearsal Activity workspace loading", () => {
	it("keeps edits made while loading and saves them against the loaded revision", async () => {
		const { workspace, listings, saves, entry } =
			createControlledActivityWorkspace();
		expect(workspace.getSnapshot().responsesLoadStatus).toBe(
			REHEARSAL_ACTIVITY_RESPONSES_LOAD_STATUS.LOADING,
		);
		workspace.updateActivityDraft(ESSAY, "Typed while loading");
		workspace.flushActivityDraftAutosave(ESSAY);
		expect(saves).toHaveLength(0);
		expect(entry(ESSAY)?.status).toBe(
			REHEARSAL_ACTIVITY_DRAFT_STATUS.SAVE_SCHEDULED,
		);

		const persistedEssay = buildActivityResponse(
			ESSAY,
			freeText("Persisted essay"),
		);
		listings[0]?.resolve(
			ok([
				persistedEssay,
				buildActivityResponse(CHOICE, singleChoice("option-b")),
			]),
		);
		await settleMicrotasks();

		expect(entry(ESSAY)).toMatchObject({
			draftValue: "Typed while loading",
			status: REHEARSAL_ACTIVITY_DRAFT_STATUS.SAVE_SCHEDULED,
		});
		expect(entry(CHOICE)).toMatchObject({
			draftValue: "option-b",
			status: REHEARSAL_ACTIVITY_DRAFT_STATUS.SAVED,
		});
		workspace.flushActivityDraftAutosave(ESSAY);
		expect(saves[0]?.command).toMatchObject({
			answer: freeText("Typed while loading"),
			expectedRevision: persistedEssay.revision,
		});
	});

	it("keeps a newer saved Response over an older read", async () => {
		const olderResponse = buildActivityResponse(ESSAY, freeText("Old"));
		const { workspace, saves, entry } = await createLoadedActivityWorkspace();
		workspace.updateActivityDraft(ESSAY, "New");
		workspace.flushActivityDraftAutosave(ESSAY);
		saves[0]?.resolve(ok(buildActivityResponse(ESSAY, freeText("New"))));
		await settleMicrotasks();
		workspace.mergeRehearsalSnapshotActivityResponses([olderResponse]);
		expect(entry(ESSAY)?.status).toBe(REHEARSAL_ACTIVITY_DRAFT_STATUS.SAVED);
	});

	it("shows a recoverable failure instead of an empty workspace", async () => {
		const { workspace, listings } = createControlledActivityWorkspace();
		listings[0]?.resolve({
			ok: false,
			failure: {
				kind: REHEARSAL_API_FAILURE_KIND.NETWORK,
				message: REHEARSAL_API_NETWORK_FAILURE_MESSAGE,
			},
		});
		await settleMicrotasks();
		expect(workspace.getSnapshot()).toMatchObject({
			responsesLoadStatus: REHEARSAL_ACTIVITY_RESPONSES_LOAD_STATUS.FAILED,
			responsesLoadError: REHEARSAL_API_NETWORK_FAILURE_MESSAGE,
		});
		expect(workspace.getSnapshot().finalizationBlockers).toContain(
			REHEARSAL_ACTIVITY_FINALIZATION_BLOCKER.RESPONSES_NOT_LOADED,
		);

		workspace.retryActivityResponsesLoad();
		listings[1]?.resolve(ok([]));
		await settleMicrotasks();
		expect(workspace.getSnapshot().responsesLoadStatus).toBe(
			REHEARSAL_ACTIVITY_RESPONSES_LOAD_STATUS.LOADED,
		);
	});

	it("ignores a load completion after disconnecting", async () => {
		const { workspace, listings, entry } = createControlledActivityWorkspace();
		workspace.disconnect();
		expect(listings[0]?.signal.aborted).toBe(true);

		const published = vi.fn();
		workspace.subscribe(published);
		listings[0]?.resolve(
			ok([buildActivityResponse(CHOICE, singleChoice("option-a"))]),
		);
		await settleMicrotasks();
		expect(published).not.toHaveBeenCalled();
		expect(entry(CHOICE)?.status).toBe(
			REHEARSAL_ACTIVITY_DRAFT_STATUS.UNANSWERED,
		);
	});

	it("keeps saving every edit after disconnecting, as leaving the page does", async () => {
		const { workspace, saves } = await createLoadedActivityWorkspace();
		workspace.updateActivityDraft(ESSAY, "Saved before leaving");
		workspace.flushActivityDraftAutosave(ESSAY);
		workspace.updateActivityDraft(ESSAY, "Typed just before leaving");
		workspace.updateActivityDraft(CHOICE, "option-a");
		workspace.disconnect();
		expect(saves.map((save) => save.command.answer)).toEqual([
			freeText("Saved before leaving"),
			singleChoice("option-a"),
		]);

		const first = buildActivityResponse(
			ESSAY,
			freeText("Saved before leaving"),
		);
		saves[0]?.resolve(ok(first));
		await settleMicrotasks();
		expect(saves[2]?.command).toMatchObject({
			answer: freeText("Typed just before leaving"),
			expectedRevision: first.revision,
		});
	});

	it("reloads cleanly when reconnected, as StrictMode remounts do", async () => {
		const { workspace, listings, entry } = createControlledActivityWorkspace();
		workspace.disconnect();
		workspace.connect();
		expect(listings).toHaveLength(2);
		listings[1]?.resolve(
			ok([buildActivityResponse(ESSAY, freeText("Loaded"))]),
		);
		await settleMicrotasks();
		expect(entry(ESSAY)?.status).toBe(REHEARSAL_ACTIVITY_DRAFT_STATUS.SAVED);
	});
});

describe("Rehearsal Activity workspace feedback", () => {
	const instructorFeedback = (assessedAt: string) => ({
		source: FEEDBACK_SOURCE.INSTRUCTOR,
		judgment: SUBMISSION_JUDGMENT.PARTIAL,
		message: "Mention the exceptions.",
		reviewerId: "instructor-1",
		assessedAt,
	});

	it("exposes the feedback of each persisted Response", async () => {
		const { listings, entry } = createControlledActivityWorkspace();
		const reviewed = {
			...buildActivityResponse(ESSAY, freeText("Essay")),
			feedback: instructorFeedback("2026-01-02T00:00:00.000Z"),
		};
		listings[0]?.resolve(ok([reviewed]));
		await settleMicrotasks();
		expect(entry(ESSAY)?.feedback).toEqual(reviewed.feedback);
		expect(entry(CHOICE)?.feedback).toBeNull();
	});

	it("takes feedback from a refreshed snapshot without replacing local edits", async () => {
		const { workspace, listings, entry } = createControlledActivityWorkspace();
		const essay = buildActivityResponse(ESSAY, freeText("Essay"));
		listings[0]?.resolve(ok([essay]));
		await settleMicrotasks();
		workspace.updateActivityDraft(ESSAY, "Editing after the review");

		workspace.mergeRehearsalSnapshotActivityResponses([
			{ ...essay, feedback: instructorFeedback("2026-01-02T00:00:00.000Z") },
		]);

		expect(entry(ESSAY)).toMatchObject({
			draftValue: "Editing after the review",
			status: REHEARSAL_ACTIVITY_DRAFT_STATUS.SAVE_SCHEDULED,
			feedback: { message: "Mention the exceptions." },
		});
	});

	it("never lets a stale read of the same revision hide feedback", async () => {
		const { workspace, listings, entry } = createControlledActivityWorkspace();
		const essay = buildActivityResponse(ESSAY, freeText("Essay"));
		workspace.mergeRehearsalSnapshotActivityResponses([
			{ ...essay, feedback: instructorFeedback("2026-01-02T00:00:00.000Z") },
		]);
		listings[0]?.resolve(ok([essay]));
		await settleMicrotasks();
		expect(entry(ESSAY)?.feedback?.message).toBe("Mention the exceptions.");
	});

	it("drops feedback when a newer revision replaces the answer", async () => {
		const { workspace, listings, saves, entry } =
			createControlledActivityWorkspace();
		const essay = buildActivityResponse(ESSAY, freeText("Essay"));
		listings[0]?.resolve(
			ok([
				{ ...essay, feedback: instructorFeedback("2026-01-02T00:00:00.000Z") },
			]),
		);
		await settleMicrotasks();
		workspace.updateActivityDraft(ESSAY, "Revised");
		workspace.flushActivityDraftAutosave(ESSAY);
		saves[0]?.resolve(ok(buildActivityResponse(ESSAY, freeText("Revised"))));
		await settleMicrotasks();
		expect(entry(ESSAY)?.feedback).toBeNull();
	});
});

describe("Rehearsal Activity workspace finalization", () => {
	it("waits for a pending save to settle before sending Finalize", async () => {
		const { workspace, saves, finalizations } =
			await createLoadedActivityWorkspace();
		workspace.updateActivityDraft(ESSAY, "Pending");
		workspace.flushActivityDraftAutosave(ESSAY);
		void workspace.finalizeRehearsal();
		await settleMicrotasks();
		expect(finalizations).toHaveLength(0);
		expect(workspace.getSnapshot()).toMatchObject({
			finalizationPhase: REHEARSAL_ACTIVITY_FINALIZATION_PHASE.SETTLING_SAVES,
			editingLocked: true,
			finalizationAttemptBlocked: false,
		});

		saves[0]?.resolve(ok(buildActivityResponse(ESSAY, freeText("Pending"))));
		await settleMicrotasks();
		expect(finalizations).toHaveLength(1);
	});

	it("refuses Finalize when a save fails while it settles, and retries it on the next try", async () => {
		const { workspace, saves, finalizations, entry } =
			await createLoadedActivityWorkspace();
		workspace.updateActivityDraft(ESSAY, "Pending");
		workspace.flushActivityDraftAutosave(ESSAY);
		void workspace.finalizeRehearsal();
		saves[0]?.resolve({
			ok: false,
			failure: {
				kind: REHEARSAL_API_FAILURE_KIND.NETWORK,
				message: REHEARSAL_API_NETWORK_FAILURE_MESSAGE,
			},
		});
		await settleMicrotasks();
		expect(finalizations).toHaveLength(0);
		expect(workspace.getSnapshot()).toMatchObject({
			finalizationPhase: REHEARSAL_ACTIVITY_FINALIZATION_PHASE.IDLE,
			finalizationAttemptBlocked: true,
			unsavedActivityIds: [ESSAY],
		});
		expect(entry(ESSAY)?.draftValue).toBe("Pending");

		void workspace.finalizeRehearsal();
		expect(saves[1]?.command.answer).toEqual(freeText("Pending"));
		saves[1]?.resolve(ok(buildActivityResponse(ESSAY, freeText("Pending"))));
		await settleMicrotasks();
		expect(finalizations).toHaveLength(1);
	});

	it("requires restoring a cleared answer before Finalize", async () => {
		const { workspace, saves, finalizations, entry } =
			await createLoadedActivityWorkspace([
				buildActivityResponse(ESSAY, freeText("Persisted")),
			]);
		workspace.updateActivityDraft(ESSAY, "");
		expect(entry(ESSAY)?.status).toBe(REHEARSAL_ACTIVITY_DRAFT_STATUS.UNSAVED);
		expect(workspace.getSnapshot().autosaveStatus).toBe(
			REHEARSAL_ACTIVITY_AUTOSAVE_STATUS.UNSAVED,
		);
		await workspace.finalizeRehearsal();
		expect(saves).toHaveLength(0);
		expect(finalizations).toHaveLength(0);
		expect(workspace.getSnapshot()).toMatchObject({
			finalizationAttemptBlocked: true,
			unsavedActivityIds: [ESSAY],
		});

		workspace.discardUnsavedActivityDrafts(
			workspace.getSnapshot().unsavedActivityIds,
		);
		expect(entry(ESSAY)).toMatchObject({
			draftValue: "Persisted",
			status: REHEARSAL_ACTIVITY_DRAFT_STATUS.SAVED,
		});
		void workspace.finalizeRehearsal();
		await settleMicrotasks();
		expect(finalizations).toHaveLength(1);
	});

	it("sends one Finalize for repeated clicks and locks edits meanwhile", async () => {
		const { workspace, finalizations, saves, reloadRehearsalWorkspace, entry } =
			await createLoadedActivityWorkspace();
		void workspace.finalizeRehearsal();
		void workspace.finalizeRehearsal();
		await settleMicrotasks();
		expect(finalizations).toHaveLength(1);
		expect(workspace.getSnapshot().editingLocked).toBe(true);

		workspace.updateActivityDraft(ESSAY, "Too late");
		workspace.flushActivityDraftAutosave(ESSAY);
		expect(entry(ESSAY)?.draftValue).toBe("");
		expect(saves).toHaveLength(0);

		finalizations[0]?.resolve(ok(finalizationResult));
		await settleMicrotasks();
		expect(workspace.getSnapshot()).toMatchObject({
			finalizationPhase: REHEARSAL_ACTIVITY_FINALIZATION_PHASE.FINALIZED,
			editingLocked: true,
		});
		expect(reloadRehearsalWorkspace).toHaveBeenCalledTimes(1);
	});

	it("maps missing required Activities and unlocks editing", async () => {
		const { workspace, finalizations } = await createLoadedActivityWorkspace();
		void workspace.finalizeRehearsal();
		await settleMicrotasks();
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
		});
	});

	it("reloads the workspace when a Finalize answer is lost", async () => {
		const { workspace, finalizations, reloadRehearsalWorkspace } =
			await createLoadedActivityWorkspace();
		void workspace.finalizeRehearsal();
		await settleMicrotasks();
		finalizations[0]?.resolve({
			ok: false,
			failure: {
				kind: REHEARSAL_API_FAILURE_KIND.NETWORK,
				message: REHEARSAL_API_NETWORK_FAILURE_MESSAGE,
			},
		});
		await settleMicrotasks();
		expect(workspace.getSnapshot().finalizationError).toBe(
			REHEARSAL_API_NETWORK_FAILURE_MESSAGE,
		);
		expect(reloadRehearsalWorkspace).toHaveBeenCalledTimes(1);
	});

	it("confirms the conversation end only when the API requires it", async () => {
		const declined = await createLoadedActivityWorkspace([], {
			finalizationRequiresConversationEndConfirmation: true,
		});
		await declined.workspace.finalizeRehearsal();
		expect(declined.workspace.getSnapshot().finalizationPhase).toBe(
			REHEARSAL_ACTIVITY_FINALIZATION_PHASE.AWAITING_CONVERSATION_END_CONFIRMATION,
		);
		expect(declined.finalizations).toHaveLength(0);
		declined.workspace.cancelRehearsalFinalization();
		expect(declined.workspace.getSnapshot()).toMatchObject({
			finalizationPhase: REHEARSAL_ACTIVITY_FINALIZATION_PHASE.IDLE,
			editingLocked: false,
		});
		expect(declined.finalizations).toHaveLength(0);

		const accepted = await createLoadedActivityWorkspace([], {
			finalizationRequiresConversationEndConfirmation: true,
		});
		await accepted.workspace.finalizeRehearsal();
		void accepted.workspace.confirmRehearsalConversationEnd();
		expect(accepted.finalizations[0]?.command).toEqual({
			confirmConversationEnd: true,
		});

		const unconfirmed = await createLoadedActivityWorkspace();
		void unconfirmed.workspace.finalizeRehearsal();
		await settleMicrotasks();
		expect(unconfirmed.finalizations[0]?.command).toEqual({
			confirmConversationEnd: false,
		});
	});
});

describe("Rehearsal Activity workspace autosave", () => {
	afterEach(() => {
		vi.useRealTimers();
	});

	async function createAutosavingActivityWorkspace(
		responses: ActivityResponse[] = [],
	) {
		const controlled = await createLoadedActivityWorkspace(responses, {
			autosaveDelayMs: REHEARSAL_ACTIVITY_AUTOSAVE_DELAY_MS,
		});
		vi.useFakeTimers();
		return controlled;
	}

	it("saves free text once after typing rests", async () => {
		const { workspace, saves, entry } =
			await createAutosavingActivityWorkspace();
		workspace.updateActivityDraft(ESSAY, "J");
		vi.advanceTimersByTime(300);
		workspace.updateActivityDraft(ESSAY, "Jo");
		vi.advanceTimersByTime(300);
		workspace.updateActivityDraft(ESSAY, "José");
		expect(entry(ESSAY)?.status).toBe(
			REHEARSAL_ACTIVITY_DRAFT_STATUS.SAVE_SCHEDULED,
		);
		vi.advanceTimersByTime(REHEARSAL_ACTIVITY_AUTOSAVE_DELAY_MS - 1);
		expect(saves).toHaveLength(0);
		vi.advanceTimersByTime(1);
		expect(saves).toHaveLength(1);
		expect(saves[0]?.command.answer).toEqual(freeText("José"));
	});

	it("reports changes as saved only once their save succeeds", async () => {
		const { workspace, saves } = await createAutosavingActivityWorkspace();
		const autosaveStatus = () => workspace.getSnapshot().autosaveStatus;
		expect(autosaveStatus()).toBe(REHEARSAL_ACTIVITY_AUTOSAVE_STATUS.IDLE);
		workspace.updateActivityDraft(ESSAY, "Typing");
		expect(autosaveStatus()).toBe(REHEARSAL_ACTIVITY_AUTOSAVE_STATUS.SAVING);
		vi.advanceTimersByTime(REHEARSAL_ACTIVITY_AUTOSAVE_DELAY_MS);
		expect(autosaveStatus()).toBe(REHEARSAL_ACTIVITY_AUTOSAVE_STATUS.SAVING);
		saves[0]?.resolve(ok(buildActivityResponse(ESSAY, freeText("Typing"))));
		await vi.advanceTimersByTimeAsync(0);
		expect(autosaveStatus()).toBe(REHEARSAL_ACTIVITY_AUTOSAVE_STATUS.SAVED);
	});

	it("forgets a failed save once the Student edits again", async () => {
		const { workspace, saves, entry } =
			await createAutosavingActivityWorkspace();
		workspace.updateActivityDraft(ESSAY, "First try");
		workspace.flushActivityDraftAutosave(ESSAY);
		saves[0]?.resolve({
			ok: false,
			failure: {
				kind: REHEARSAL_API_FAILURE_KIND.NETWORK,
				message: REHEARSAL_API_NETWORK_FAILURE_MESSAGE,
			},
		});
		await vi.advanceTimersByTimeAsync(0);
		expect(entry(ESSAY)?.status).toBe(
			REHEARSAL_ACTIVITY_DRAFT_STATUS.SAVE_FAILED,
		);
		workspace.updateActivityDraft(ESSAY, "Second try");
		expect(entry(ESSAY)).toMatchObject({
			status: REHEARSAL_ACTIVITY_DRAFT_STATUS.SAVE_SCHEDULED,
			saveError: null,
		});
		vi.advanceTimersByTime(REHEARSAL_ACTIVITY_AUTOSAVE_DELAY_MS);
		expect(saves[1]?.command.answer).toEqual(freeText("Second try"));
	});

	it("saves a choice at once", async () => {
		const { workspace, saves } = await createAutosavingActivityWorkspace();
		workspace.updateActivityDraft(CHOICE, "option-b");
		expect(saves).toHaveLength(1);
		expect(saves[0]?.command.answer).toEqual(singleChoice("option-b"));
	});

	it("does not schedule a save for a draft that is not an answer", async () => {
		const { workspace, saves, entry } = await createAutosavingActivityWorkspace(
			[buildActivityResponse(ESSAY, freeText("Persisted"))],
		);
		workspace.updateActivityDraft(ESSAY, "   ");
		vi.advanceTimersByTime(REHEARSAL_ACTIVITY_AUTOSAVE_DELAY_MS * 2);
		expect(saves).toHaveLength(0);
		expect(entry(ESSAY)?.status).toBe(REHEARSAL_ACTIVITY_DRAFT_STATUS.UNSAVED);
	});

	it("saves at once when the field is left", async () => {
		const { workspace, saves } = await createAutosavingActivityWorkspace();
		workspace.updateActivityDraft(ESSAY, "Leaving");
		workspace.flushActivityDraftAutosave(ESSAY);
		expect(saves).toHaveLength(1);
		vi.advanceTimersByTime(REHEARSAL_ACTIVITY_AUTOSAVE_DELAY_MS * 2);
		expect(saves).toHaveLength(1);
	});

	it("sends a scheduled save before Finalize instead of refusing it", async () => {
		const { workspace, saves, finalizations } =
			await createAutosavingActivityWorkspace();
		workspace.updateActivityDraft(ESSAY, "Just typed");
		void workspace.finalizeRehearsal();
		expect(saves).toHaveLength(1);
		expect(finalizations).toHaveLength(0);
		saves[0]?.resolve(ok(buildActivityResponse(ESSAY, freeText("Just typed"))));
		await vi.advanceTimersByTimeAsync(0);
		expect(finalizations).toHaveLength(1);
	});

	it("keeps untouched entries and lists identical across edits", async () => {
		const { workspace } = await createAutosavingActivityWorkspace();
		const before = workspace.getSnapshot();
		workspace.updateActivityDraft(ESSAY, "Only the essay changes");
		const after = workspace.getSnapshot();
		expect(after.entries[CHOICE]).toBe(before.entries[CHOICE]);
		expect(after.entries[ESSAY]).not.toBe(before.entries[ESSAY]);
		expect(after.missingActivityIds).toBe(before.missingActivityIds);
		expect(after.unansweredRequiredActivityIds).toBe(
			before.unansweredRequiredActivityIds,
		);
	});

	it("reports leaving as unsafe while a save is due or in flight", async () => {
		const { workspace, saves } = await createAutosavingActivityWorkspace();
		expect(workspace.hasUnsettledActivityDrafts()).toBe(false);
		workspace.updateActivityDraft(ESSAY, "Typing");
		expect(workspace.hasUnsettledActivityDrafts()).toBe(true);
		vi.advanceTimersByTime(REHEARSAL_ACTIVITY_AUTOSAVE_DELAY_MS);
		expect(workspace.hasUnsettledActivityDrafts()).toBe(true);
		saves[0]?.resolve(ok(buildActivityResponse(ESSAY, freeText("Typing"))));
		await vi.runAllTimersAsync();
		expect(workspace.hasUnsettledActivityDrafts()).toBe(false);
	});
});
