import {
	REHEARSAL_LIFECYCLE_HTTP_ERROR_CODE,
	type RehearsalFinalizationCommand,
	type RehearsalFinalizationResult,
	RehearsalLifecycleHttpErrorResponseSchema,
} from "@rehearsal/shared/contracts/rehearsal";
import {
	ACTIVITY_TYPE,
	ANSWER_TYPE,
	type ActivityAnswer,
} from "@rehearsal/shared";
import type {
	ActivityResponse,
	ActivityResponseSaveCommand,
} from "@rehearsal/shared/contracts/activity-response";
import type { RehearsalWorkspace } from "@/api/rehearsals";
import {
	narrowRehearsalApiDomainFailure,
	REHEARSAL_API_FAILURE_KIND,
	type RehearsalApiResult,
} from "@/lib/api-client";

type RehearsalWorkspaceActivity = RehearsalWorkspace["activities"][number];

/** Whether the Student's saved Activity Responses are known yet. */
export const REHEARSAL_ACTIVITY_RESPONSES_LOAD_STATUS = {
	LOADING: "loading",
	LOADED: "loaded",
	FAILED: "failed",
} as const;
export type RehearsalActivityResponsesLoadStatus =
	(typeof REHEARSAL_ACTIVITY_RESPONSES_LOAD_STATUS)[keyof typeof REHEARSAL_ACTIVITY_RESPONSES_LOAD_STATUS];

/** How one Activity's editable answer relates to its persisted Response. */
export const REHEARSAL_ACTIVITY_DRAFT_STATUS = {
	UNANSWERED: "unanswered",
	/** Differs from the API but is not an answer to save, such as a cleared answer. */
	UNSAVED: "unsaved",
	/** An autosave of this draft is due shortly, or waits for the saved Responses to load. */
	SAVE_SCHEDULED: "save_scheduled",
	SAVING: "saving",
	/** The save failed, or the saved Responses could not be loaded to save against. */
	SAVE_FAILED: "save_failed",
	SAVED: "saved",
} as const;
export type RehearsalActivityDraftStatus =
	(typeof REHEARSAL_ACTIVITY_DRAFT_STATUS)[keyof typeof REHEARSAL_ACTIVITY_DRAFT_STATUS];

/** How the Student's edits stand with the API, across every Activity. */
export const REHEARSAL_ACTIVITY_AUTOSAVE_STATUS = {
	/** Nothing edited since the workspace connected. */
	IDLE: "idle",
	SAVING: "saving",
	/** Every edit is saved. */
	SAVED: "saved",
	/** A save failed; retrying sends it again. */
	SAVE_FAILED: "save_failed",
	/** A cleared answer is not saved; the earlier answer can be restored. */
	UNSAVED: "unsaved",
} as const;
export type RehearsalActivityAutosaveStatus =
	(typeof REHEARSAL_ACTIVITY_AUTOSAVE_STATUS)[keyof typeof REHEARSAL_ACTIVITY_AUTOSAVE_STATUS];

export const REHEARSAL_ACTIVITY_FINALIZATION_PHASE = {
	IDLE: "idle",
	/** Finalize was asked for; due and in-flight saves are settling first. */
	SETTLING_SAVES: "settling_saves",
	/** Every answer is saved; the Student still has to confirm ending the conversation. */
	AWAITING_CONVERSATION_END_CONFIRMATION:
		"awaiting_conversation_end_confirmation",
	FINALIZING: "finalizing",
	/** Accepted by the API; edits stay locked until the reloaded snapshot arrives. */
	FINALIZED: "finalized",
} as const;
export type RehearsalActivityFinalizationPhase =
	(typeof REHEARSAL_ACTIVITY_FINALIZATION_PHASE)[keyof typeof REHEARSAL_ACTIVITY_FINALIZATION_PHASE];

/** Why the browser refuses to send Finalize; the API still validates the rest. */
export const REHEARSAL_ACTIVITY_FINALIZATION_BLOCKER = {
	RESPONSES_NOT_LOADED: "responses_not_loaded",
	SAVE_PENDING: "save_pending",
	UNSAVED_CHANGES: "unsaved_changes",
} as const;
export type RehearsalActivityFinalizationBlocker =
	(typeof REHEARSAL_ACTIVITY_FINALIZATION_BLOCKER)[keyof typeof REHEARSAL_ACTIVITY_FINALIZATION_BLOCKER];

/**
 * How long a free-text draft rests before it saves on its own. Long enough
 * that a sentence typed at speed is one request, short enough that switching
 * views or closing the tab rarely finds an unsaved answer. A single-choice
 * answer is one deliberate click and saves at once.
 */
export const REHEARSAL_ACTIVITY_AUTOSAVE_DELAY_MS = 800;

const REHEARSAL_ACTIVITY_SAVE_FAILURE_MESSAGE =
	"Não foi possível salvar a resposta.";
const REHEARSAL_ACTIVITY_FINALIZATION_FAILURE_MESSAGE =
	"Não foi possível finalizar a prática.";
const REHEARSAL_ACTIVITY_REQUIRED_RESPONSES_MISSING_MESSAGE =
	"Responda todas as atividades obrigatórias antes de finalizar.";

export type RehearsalActivityWorkspaceEntry = {
	/** A free-text value or a selected option id; empty when nothing is chosen. */
	draftValue: string;
	status: RehearsalActivityDraftStatus;
	saveError: string | null;
	/** The draft differs from the persisted Response (or there is none yet). */
	unsaved: boolean;
	/** A Response is persisted, whatever the draft says now. */
	persisted: boolean;
	/**
	 * Feedback on the persisted Response, as far as the API lets the Student
	 * see it: nothing until the Rehearsal is read-only, then Instructor
	 * feedback, plus automatic feedback when the Room shows it.
	 */
	feedback: ActivityResponse["feedback"];
};

/**
 * Entries and id lists keep their identity across publishes while their
 * content is unchanged, so a view subscribed to one Activity re-renders only
 * when that Activity changes.
 */
export type RehearsalActivityWorkspaceSnapshot = {
	responsesLoadStatus: RehearsalActivityResponsesLoadStatus;
	responsesLoadError: string | null;
	entries: Readonly<Record<string, RehearsalActivityWorkspaceEntry>>;
	autosaveStatus: RehearsalActivityAutosaveStatus;
	persistedResponseCount: number;
	/** Required Activities with no persisted Response; the API stays the judge. */
	unansweredRequiredActivityIds: readonly string[];
	editingLocked: boolean;
	finalizationPhase: RehearsalActivityFinalizationPhase;
	/** Current blockers; empty when Finalize may be sent. */
	finalizationBlockers: readonly RehearsalActivityFinalizationBlocker[];
	/** Activities whose save failed or whose answer was cleared, to resolve before Finalize. */
	unsavedActivityIds: readonly string[];
	/** Set once a Finalize click was refused locally, until it can proceed. */
	finalizationAttemptBlocked: boolean;
	finalizationError: string | null;
	missingActivityIds: readonly string[];
};

export type RehearsalActivityWorkspaceInputs = {
	activities: readonly RehearsalWorkspaceActivity[];
	activityResponseEditingAllowed: boolean;
	finalizationRequiresConversationEndConfirmation: boolean;
};

type RehearsalActivityPendingSave = {
	requestId: number;
	submittedAnswer: ActivityAnswer;
};

type RehearsalActivityEntryState = {
	draftValue: string;
	/** Set by any local edit; an initial load never replaces such a draft. */
	draftEditedLocally: boolean;
	persistedResponse: ActivityResponse | null;
	pendingSave: RehearsalActivityPendingSave | null;
	/** An edit arrived during the pending save; the newest draft saves next. */
	saveQueued: boolean;
	saveError: string | null;
};

const EMPTY_REHEARSAL_ACTIVITY_ENTRY_STATE: RehearsalActivityEntryState = {
	draftValue: "",
	draftEditedLocally: false,
	persistedResponse: null,
	pendingSave: null,
	saveQueued: false,
	saveError: null,
};

function convertActivityResponseToDraftValue(response: ActivityResponse) {
	return response.answer.type === ANSWER_TYPE.FREE_TEXT
		? response.answer.value
		: response.answer.optionId;
}

/** The answer a draft would submit, or null when it is not a valid answer. */
export function buildRehearsalActivityAnswerFromDraft(
	activity: RehearsalWorkspaceActivity,
	draftValue: string,
): ActivityAnswer | null {
	if (activity.type === ACTIVITY_TYPE.FREE_TEXT) {
		const value = draftValue.trim();
		return value.length > 0 ? { type: ANSWER_TYPE.FREE_TEXT, value } : null;
	}
	return activity.configuration.options.some(
		(option) => option.id === draftValue,
	)
		? { type: ANSWER_TYPE.SINGLE_CHOICE, optionId: draftValue }
		: null;
}

function areRehearsalActivityAnswersEqual(
	left: ActivityAnswer,
	right: ActivityAnswer,
) {
	if (left.type === ANSWER_TYPE.FREE_TEXT) {
		return right.type === ANSWER_TYPE.FREE_TEXT && left.value === right.value;
	}
	return (
		right.type === ANSWER_TYPE.SINGLE_CHOICE && left.optionId === right.optionId
	);
}

/** An absent Response with an empty draft is unanswered, not unsaved. */
function isRehearsalActivityDraftUnsaved(
	activity: RehearsalWorkspaceActivity,
	entry: RehearsalActivityEntryState,
) {
	const answer = buildRehearsalActivityAnswerFromDraft(
		activity,
		entry.draftValue,
	);
	if (entry.persistedResponse === null) return answer !== null;
	return (
		answer === null ||
		!areRehearsalActivityAnswersEqual(answer, entry.persistedResponse.answer)
	);
}

function readActivityResponseFeedbackInstant(response: ActivityResponse) {
	return response.feedback
		? Date.parse(response.feedback.assessedAt)
		: Number.NEGATIVE_INFINITY;
}

/**
 * Responses arrive from the list, from saves, and from refreshed workspace
 * snapshots, in any order. A later revision wins; within one revision the
 * read carrying newer feedback wins, so a stale read never hides feedback.
 */
function selectNewerActivityResponse(
	current: ActivityResponse | null,
	candidate: ActivityResponse,
) {
	if (current === null) return candidate;
	if (candidate.revision !== current.revision) {
		return candidate.revision > current.revision ? candidate : current;
	}
	return readActivityResponseFeedbackInstant(candidate) >=
		readActivityResponseFeedbackInstant(current)
		? candidate
		: current;
}

function areRehearsalActivityWorkspaceEntriesEqual(
	left: RehearsalActivityWorkspaceEntry,
	right: RehearsalActivityWorkspaceEntry,
) {
	return (
		left.draftValue === right.draftValue &&
		left.status === right.status &&
		left.saveError === right.saveError &&
		left.unsaved === right.unsaved &&
		left.persisted === right.persisted &&
		left.feedback === right.feedback
	);
}

/** Keeps the previous list when its content is unchanged. */
function reuseRehearsalActivityIdList<Item>(
	previous: readonly Item[] | undefined,
	next: readonly Item[],
): readonly Item[] {
	if (
		previous &&
		previous.length === next.length &&
		previous.every((item, index) => item === next[index])
	) {
		return previous;
	}
	return next;
}

/**
 * Owns the Student's Activity drafts for one Rehearsal: each Activity keeps
 * its editable answer, its last persisted Response, its pending save, and its
 * save error. Every edit saves on its own: free text once typing rests, a
 * choice at once, and an edit made during a save right after it with the
 * revision that save returned, so the newest draft always reaches the API and
 * no two saves of one Activity overlap. Nothing saves before the persisted
 * Responses load, since a save must name the revision it replaces; edits made
 * meanwhile save once the load lands. Completions apply only to the request
 * that started them, so a stale answer can neither clear a newer pending save
 * nor replace a newer draft. Disconnecting sends due saves at once and lets
 * saves in flight finish, so leaving the page never drops an edit.
 *
 * Finalize first retries failed saves and lets every due and in-flight save
 * settle, then refuses if a draft still differs from what the API holds (a
 * save that failed again, or a cleared answer that cannot be saved), so
 * Finalize never silently locks an older answer. Ending the conversation is
 * confirmed through this workspace's own phase, never a blocking browser
 * dialog. The API stays the judge of required Activities, capabilities, and
 * lifecycle.
 */
export function createRehearsalActivityWorkspace(dependencies: {
	listActivityResponses: (
		signal: AbortSignal,
	) => Promise<RehearsalApiResult<ActivityResponse[]>>;
	saveActivityResponse: (
		command: ActivityResponseSaveCommand,
	) => Promise<RehearsalApiResult<ActivityResponse>>;
	finalizeRehearsal: (
		command: RehearsalFinalizationCommand,
	) => Promise<RehearsalApiResult<RehearsalFinalizationResult>>;
	/** Reads the server again after Finalize, or after an outcome is unknown. */
	reloadRehearsalWorkspace: () => void;
	/** How long a free-text draft rests before saving. */
	autosaveDelayMs?: number;
}) {
	const autosaveDelayMs =
		dependencies.autosaveDelayMs ?? REHEARSAL_ACTIVITY_AUTOSAVE_DELAY_MS;
	let inputs: RehearsalActivityWorkspaceInputs = {
		activities: [],
		activityResponseEditingAllowed: false,
		finalizationRequiresConversationEndConfirmation: false,
	};
	const entryStates = new Map<string, RehearsalActivityEntryState>();
	const autosaveTimers = new Map<string, ReturnType<typeof setTimeout>>();
	const settledSaveWaiters = new Set<() => void>();
	let responsesLoadStatus: RehearsalActivityResponsesLoadStatus =
		REHEARSAL_ACTIVITY_RESPONSES_LOAD_STATUS.LOADING;
	let responsesLoadError: string | null = null;
	let finalizationPhase: RehearsalActivityFinalizationPhase =
		REHEARSAL_ACTIVITY_FINALIZATION_PHASE.IDLE;
	let finalizationAttemptBlocked = false;
	let finalizationError: string | null = null;
	let missingActivityIds: readonly string[] = [];
	/** Some save succeeded since connecting, so "saved" means the Student's edits. */
	let activityResponseSavedSinceConnect = false;

	let connectionGeneration = 0;
	let connected = false;
	let responsesListing: AbortController | null = null;
	let nextSaveRequestId = 0;

	const listeners = new Set<() => void>();
	let snapshot: RehearsalActivityWorkspaceSnapshot | null = null;
	snapshot = buildSnapshot();

	function readEntryState(activityId: string) {
		return entryStates.get(activityId) ?? EMPTY_REHEARSAL_ACTIVITY_ENTRY_STATE;
	}

	function writeEntryState(
		activityId: string,
		change: Partial<RehearsalActivityEntryState>,
	) {
		entryStates.set(activityId, { ...readEntryState(activityId), ...change });
	}

	function findActivity(activityId: string) {
		return inputs.activities.find((activity) => activity.id === activityId);
	}

	/** Drafts change only while nothing about Finalize is under way. */
	function isEditingLocked() {
		return (
			!inputs.activityResponseEditingAllowed ||
			finalizationPhase !== REHEARSAL_ACTIVITY_FINALIZATION_PHASE.IDLE
		);
	}

	/** Saves also run while Finalize waits for them to settle. */
	function isSavingAllowed() {
		return (
			inputs.activityResponseEditingAllowed &&
			(finalizationPhase === REHEARSAL_ACTIVITY_FINALIZATION_PHASE.IDLE ||
				finalizationPhase ===
					REHEARSAL_ACTIVITY_FINALIZATION_PHASE.SETTLING_SAVES)
		);
	}

	function hasUnsettledSaves() {
		if (autosaveTimers.size > 0) return true;
		for (const entry of entryStates.values()) {
			if (entry.pendingSave || entry.saveQueued) return true;
		}
		return false;
	}

	function readActivityDraftStatus(
		activity: RehearsalWorkspaceActivity,
		entry: RehearsalActivityEntryState,
	): RehearsalActivityDraftStatus {
		if (entry.pendingSave) return REHEARSAL_ACTIVITY_DRAFT_STATUS.SAVING;
		if (!isRehearsalActivityDraftUnsaved(activity, entry)) {
			return entry.persistedResponse
				? REHEARSAL_ACTIVITY_DRAFT_STATUS.SAVED
				: REHEARSAL_ACTIVITY_DRAFT_STATUS.UNANSWERED;
		}
		if (
			autosaveTimers.has(activity.id) ||
			entry.saveQueued ||
			responsesLoadStatus === REHEARSAL_ACTIVITY_RESPONSES_LOAD_STATUS.LOADING
		) {
			return REHEARSAL_ACTIVITY_DRAFT_STATUS.SAVE_SCHEDULED;
		}
		if (
			entry.saveError ||
			responsesLoadStatus === REHEARSAL_ACTIVITY_RESPONSES_LOAD_STATUS.FAILED
		) {
			return REHEARSAL_ACTIVITY_DRAFT_STATUS.SAVE_FAILED;
		}
		return REHEARSAL_ACTIVITY_DRAFT_STATUS.UNSAVED;
	}

	/** A failure outranks saving, which outranks a cleared answer. */
	function readActivityAutosaveStatus(
		draftStatuses: ReadonlySet<RehearsalActivityDraftStatus>,
	): RehearsalActivityAutosaveStatus {
		if (draftStatuses.has(REHEARSAL_ACTIVITY_DRAFT_STATUS.SAVE_FAILED)) {
			return REHEARSAL_ACTIVITY_AUTOSAVE_STATUS.SAVE_FAILED;
		}
		if (
			draftStatuses.has(REHEARSAL_ACTIVITY_DRAFT_STATUS.SAVING) ||
			draftStatuses.has(REHEARSAL_ACTIVITY_DRAFT_STATUS.SAVE_SCHEDULED)
		) {
			return REHEARSAL_ACTIVITY_AUTOSAVE_STATUS.SAVING;
		}
		if (draftStatuses.has(REHEARSAL_ACTIVITY_DRAFT_STATUS.UNSAVED)) {
			return REHEARSAL_ACTIVITY_AUTOSAVE_STATUS.UNSAVED;
		}
		return activityResponseSavedSinceConnect
			? REHEARSAL_ACTIVITY_AUTOSAVE_STATUS.SAVED
			: REHEARSAL_ACTIVITY_AUTOSAVE_STATUS.IDLE;
	}

	function buildSnapshot(): RehearsalActivityWorkspaceSnapshot {
		const previous = snapshot;
		const editingLocked = isEditingLocked();
		const entries: Record<string, RehearsalActivityWorkspaceEntry> = {};
		const unsavedActivityIds: string[] = [];
		const unansweredRequiredActivityIds: string[] = [];
		const draftStatuses = new Set<RehearsalActivityDraftStatus>();
		let persistedResponseCount = 0;
		for (const activity of inputs.activities) {
			const entry = readEntryState(activity.id);
			const status = readActivityDraftStatus(activity, entry);
			draftStatuses.add(status);
			if (
				status === REHEARSAL_ACTIVITY_DRAFT_STATUS.UNSAVED ||
				status === REHEARSAL_ACTIVITY_DRAFT_STATUS.SAVE_FAILED
			) {
				unsavedActivityIds.push(activity.id);
			}
			if (entry.persistedResponse) persistedResponseCount += 1;
			else if (activity.required)
				unansweredRequiredActivityIds.push(activity.id);
			const nextEntry: RehearsalActivityWorkspaceEntry = {
				draftValue: entry.draftValue,
				status,
				saveError: entry.saveError,
				unsaved: isRehearsalActivityDraftUnsaved(activity, entry),
				persisted: entry.persistedResponse !== null,
				feedback: entry.persistedResponse?.feedback ?? null,
			};
			const previousEntry = previous?.entries[activity.id];
			entries[activity.id] =
				previousEntry &&
				areRehearsalActivityWorkspaceEntriesEqual(previousEntry, nextEntry)
					? previousEntry
					: nextEntry;
		}
		const finalizationBlockers: RehearsalActivityFinalizationBlocker[] = [];
		if (
			responsesLoadStatus !== REHEARSAL_ACTIVITY_RESPONSES_LOAD_STATUS.LOADED
		) {
			finalizationBlockers.push(
				REHEARSAL_ACTIVITY_FINALIZATION_BLOCKER.RESPONSES_NOT_LOADED,
			);
		}
		if (hasUnsettledSaves()) {
			finalizationBlockers.push(
				REHEARSAL_ACTIVITY_FINALIZATION_BLOCKER.SAVE_PENDING,
			);
		}
		if (unsavedActivityIds.length > 0) {
			finalizationBlockers.push(
				REHEARSAL_ACTIVITY_FINALIZATION_BLOCKER.UNSAVED_CHANGES,
			);
		}
		return {
			responsesLoadStatus,
			responsesLoadError,
			entries,
			autosaveStatus: readActivityAutosaveStatus(draftStatuses),
			persistedResponseCount,
			unansweredRequiredActivityIds: reuseRehearsalActivityIdList(
				previous?.unansweredRequiredActivityIds,
				unansweredRequiredActivityIds,
			),
			editingLocked,
			finalizationPhase,
			finalizationBlockers: reuseRehearsalActivityIdList(
				previous?.finalizationBlockers,
				finalizationBlockers,
			),
			unsavedActivityIds: reuseRehearsalActivityIdList(
				previous?.unsavedActivityIds,
				unsavedActivityIds,
			),
			finalizationAttemptBlocked:
				finalizationAttemptBlocked &&
				finalizationBlockers.some(
					(blocker) =>
						blocker !== REHEARSAL_ACTIVITY_FINALIZATION_BLOCKER.SAVE_PENDING,
				),
			finalizationError,
			missingActivityIds: reuseRehearsalActivityIdList(
				previous?.missingActivityIds,
				missingActivityIds,
			),
		};
	}

	function publish() {
		snapshot = buildSnapshot();
		// Once the blockers clear, a later edit does not resurface the refusal.
		if (snapshot.finalizationBlockers.length === 0) {
			finalizationAttemptBlocked = false;
		}
		if (!hasUnsettledSaves()) {
			for (const resolve of settledSaveWaiters) resolve();
			settledSaveWaiters.clear();
		}
		for (const listener of listeners) listener();
	}

	function clearActivityAutosave(activityId: string) {
		const timer = autosaveTimers.get(activityId);
		if (timer === undefined) return false;
		clearTimeout(timer);
		autosaveTimers.delete(activityId);
		return true;
	}

	function clearAllActivityAutosaves() {
		for (const timer of autosaveTimers.values()) clearTimeout(timer);
		autosaveTimers.clear();
	}

	/** Schedules the draft's save; a draft that is not a valid answer waits. */
	function scheduleActivityAutosave(activity: RehearsalWorkspaceActivity) {
		clearActivityAutosave(activity.id);
		const entry = readEntryState(activity.id);
		// Reverting to the last persisted answer still needs a write if a
		// different answer is on its way to the server.
		const answer = buildRehearsalActivityAnswerFromDraft(
			activity,
			entry.draftValue,
		);
		if (
			!answer ||
			(entry.pendingSave
				? areRehearsalActivityAnswersEqual(
						answer,
						entry.pendingSave.submittedAnswer,
					)
				: !isRehearsalActivityDraftUnsaved(activity, entry))
		) {
			return;
		}
		if (activity.type === ACTIVITY_TYPE.SINGLE_CHOICE) {
			void saveActivityResponse(activity.id);
			return;
		}
		autosaveTimers.set(
			activity.id,
			setTimeout(() => {
				autosaveTimers.delete(activity.id);
				void saveActivityResponse(activity.id);
			}, autosaveDelayMs),
		);
	}

	function mergeLoadedActivityResponses(
		responses: readonly ActivityResponse[],
	) {
		for (const response of responses) {
			const entry = readEntryState(response.activityId);
			const persistedResponse = selectNewerActivityResponse(
				entry.persistedResponse,
				response,
			);
			writeEntryState(response.activityId, {
				persistedResponse,
				draftValue: entry.draftEditedLocally
					? entry.draftValue
					: convertActivityResponseToDraftValue(persistedResponse),
			});
		}
	}

	function loadActivityResponses() {
		responsesListing?.abort();
		const listing = new AbortController();
		responsesListing = listing;
		const generation = connectionGeneration;
		responsesLoadStatus = REHEARSAL_ACTIVITY_RESPONSES_LOAD_STATUS.LOADING;
		responsesLoadError = null;
		publish();
		void dependencies.listActivityResponses(listing.signal).then(
			(result) => {
				if (generation !== connectionGeneration || listing.signal.aborted) {
					return;
				}
				responsesListing = null;
				if (result.ok) {
					mergeLoadedActivityResponses(result.data);
					responsesLoadStatus = REHEARSAL_ACTIVITY_RESPONSES_LOAD_STATUS.LOADED;
					// Edits made while loading save now that their revision is known.
					for (const activity of inputs.activities) {
						if (readEntryState(activity.id).draftEditedLocally) {
							scheduleActivityAutosave(activity);
						}
					}
				} else {
					responsesLoadStatus = REHEARSAL_ACTIVITY_RESPONSES_LOAD_STATUS.FAILED;
					responsesLoadError = result.failure.message;
				}
				publish();
			},
			() => {
				// Aborted because the panel disconnected or a reload replaced it.
			},
		);
	}

	/**
	 * Saves the current draft now. While a save of the same Activity is in
	 * flight, the request is queued and sent with the newest draft once that
	 * save answers. Before the persisted Responses load, the draft waits.
	 */
	async function saveActivityResponse(activityId: string) {
		const activity = findActivity(activityId);
		if (!activity || !isSavingAllowed()) return;
		clearActivityAutosave(activityId);
		if (
			responsesLoadStatus !== REHEARSAL_ACTIVITY_RESPONSES_LOAD_STATUS.LOADED
		) {
			return;
		}
		const entry = readEntryState(activityId);
		if (entry.pendingSave) {
			if (!entry.saveQueued) {
				writeEntryState(activityId, { saveQueued: true });
				publish();
			}
			return;
		}
		const submittedAnswer = buildRehearsalActivityAnswerFromDraft(
			activity,
			entry.draftValue,
		);
		if (
			submittedAnswer === null ||
			!isRehearsalActivityDraftUnsaved(activity, entry)
		) {
			return;
		}

		nextSaveRequestId += 1;
		const requestId = nextSaveRequestId;
		writeEntryState(activityId, {
			pendingSave: { requestId, submittedAnswer },
			saveQueued: false,
			saveError: null,
		});
		publish();

		let result: RehearsalApiResult<ActivityResponse> | null = null;
		try {
			result = await dependencies.saveActivityResponse({
				activityId,
				answer: submittedAnswer,
				expectedRevision: entry.persistedResponse?.revision ?? null,
			});
		} catch {
			result = null;
		}
		// A save outlives a disconnect, so leaving never drops the newest edit.
		const settledEntry = readEntryState(activityId);
		if (settledEntry.pendingSave?.requestId !== requestId) return;
		const saveQueued = settledEntry.saveQueued;
		if (result?.ok) {
			activityResponseSavedSinceConnect = true;
			writeEntryState(activityId, {
				pendingSave: null,
				saveQueued: false,
				persistedResponse: selectNewerActivityResponse(
					settledEntry.persistedResponse,
					result.data,
				),
			});
			missingActivityIds = missingActivityIds.filter(
				(identifier) => identifier !== activityId,
			);
		} else {
			writeEntryState(activityId, {
				pendingSave: null,
				saveQueued: false,
				saveError:
					result?.failure.message ?? REHEARSAL_ACTIVITY_SAVE_FAILURE_MESSAGE,
			});
		}
		// A queued edit is sent before the settle publishes, so Finalize never
		// sees a gap between the two saves.
		if (saveQueued) {
			void saveActivityResponse(activityId);
			if (readEntryState(activityId).pendingSave) return;
		}
		publish();
	}

	/** Sends every due autosave now. */
	function sendDueActivityAutosaves() {
		const dueActivityIds = [...autosaveTimers.keys()];
		clearAllActivityAutosaves();
		for (const activityId of dueActivityIds) {
			void saveActivityResponse(activityId);
		}
	}

	/** Sends every failed save again; a save of an unchanged answer is skipped. */
	function retryFailedActivityResponseSaves() {
		for (const [activityId, entry] of entryStates) {
			if (entry.saveError !== null && entry.pendingSave === null) {
				void saveActivityResponse(activityId);
			}
		}
	}

	/** Sends every due save now and resolves once none is unsettled. */
	function settleActivityDraftSaves() {
		sendDueActivityAutosaves();
		if (!hasUnsettledSaves()) return Promise.resolve();
		return new Promise<void>((resolve) => {
			settledSaveWaiters.add(resolve);
		});
	}

	async function sendRehearsalFinalization(confirmConversationEnd: boolean) {
		const generation = connectionGeneration;
		finalizationPhase = REHEARSAL_ACTIVITY_FINALIZATION_PHASE.FINALIZING;
		publish();

		let result: RehearsalApiResult<RehearsalFinalizationResult> | null = null;
		try {
			result = await dependencies.finalizeRehearsal({ confirmConversationEnd });
		} catch {
			result = null;
		}
		if (generation !== connectionGeneration) return;

		if (result?.ok) {
			finalizationPhase = REHEARSAL_ACTIVITY_FINALIZATION_PHASE.FINALIZED;
			publish();
			dependencies.reloadRehearsalWorkspace();
			return;
		}

		finalizationPhase = REHEARSAL_ACTIVITY_FINALIZATION_PHASE.IDLE;
		const lifecycleFailure = result
			? narrowRehearsalApiDomainFailure(
					result.failure,
					RehearsalLifecycleHttpErrorResponseSchema,
				)
			: null;
		if (
			lifecycleFailure?.code ===
			REHEARSAL_LIFECYCLE_HTTP_ERROR_CODE.REQUIRED_ACTIVITY_RESPONSES_MISSING
		) {
			const missing = lifecycleFailure.details.missingActivityIds;
			missingActivityIds = inputs.activities
				.filter((activity) => missing.includes(activity.id))
				.map((activity) => activity.id);
			finalizationError = REHEARSAL_ACTIVITY_REQUIRED_RESPONSES_MISSING_MESSAGE;
		} else {
			finalizationError =
				result?.failure.message ??
				REHEARSAL_ACTIVITY_FINALIZATION_FAILURE_MESSAGE;
		}
		publish();
		// Without an answer, Finalize may still have committed.
		if (
			result === null ||
			result.failure.kind === REHEARSAL_API_FAILURE_KIND.NETWORK
		) {
			dependencies.reloadRehearsalWorkspace();
		}
	}

	async function finalizeRehearsalActivityWorkspace() {
		if (
			finalizationPhase !== REHEARSAL_ACTIVITY_FINALIZATION_PHASE.IDLE ||
			!inputs.activityResponseEditingAllowed
		) {
			return;
		}
		if (
			responsesLoadStatus !== REHEARSAL_ACTIVITY_RESPONSES_LOAD_STATUS.LOADED
		) {
			finalizationAttemptBlocked = true;
			publish();
			return;
		}
		const generation = connectionGeneration;
		finalizationPhase = REHEARSAL_ACTIVITY_FINALIZATION_PHASE.SETTLING_SAVES;
		finalizationAttemptBlocked = false;
		finalizationError = null;
		missingActivityIds = [];
		publish();

		retryFailedActivityResponseSaves();
		await settleActivityDraftSaves();
		if (
			generation !== connectionGeneration ||
			finalizationPhase !== REHEARSAL_ACTIVITY_FINALIZATION_PHASE.SETTLING_SAVES
		) {
			return;
		}
		finalizationPhase = REHEARSAL_ACTIVITY_FINALIZATION_PHASE.IDLE;
		if (buildSnapshot().finalizationBlockers.length > 0) {
			finalizationAttemptBlocked = true;
			publish();
			return;
		}
		if (inputs.finalizationRequiresConversationEndConfirmation) {
			finalizationPhase =
				REHEARSAL_ACTIVITY_FINALIZATION_PHASE.AWAITING_CONVERSATION_END_CONFIRMATION;
			publish();
			return;
		}
		await sendRehearsalFinalization(false);
	}

	return {
		getSnapshot: () => snapshot as RehearsalActivityWorkspaceSnapshot,
		subscribe(listener: () => void) {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},
		updateInputs(nextInputs: RehearsalActivityWorkspaceInputs) {
			inputs = nextInputs;
			publish();
		},
		/** Starts loading persisted Responses; idempotent while connected. */
		connect() {
			if (connected) return;
			connected = true;
			loadActivityResponses();
		},
		/**
		 * Abandons the load and any Finalize under way, but sends due saves at
		 * once and lets saves in flight finish, so leaving keeps every edit.
		 */
		disconnect() {
			if (!connected) return;
			connected = false;
			connectionGeneration += 1;
			responsesListing?.abort();
			responsesListing = null;
			sendDueActivityAutosaves();
			if (
				finalizationPhase !== REHEARSAL_ACTIVITY_FINALIZATION_PHASE.IDLE &&
				finalizationPhase !== REHEARSAL_ACTIVITY_FINALIZATION_PHASE.FINALIZED
			) {
				finalizationPhase = REHEARSAL_ACTIVITY_FINALIZATION_PHASE.IDLE;
			}
			for (const resolve of settledSaveWaiters) resolve();
			settledSaveWaiters.clear();
		},
		retryActivityResponsesLoad() {
			if (
				connected &&
				responsesLoadStatus === REHEARSAL_ACTIVITY_RESPONSES_LOAD_STATUS.FAILED
			) {
				loadActivityResponses();
			}
		},
		/** Retries whatever kept edits from saving: the load, or failed saves. */
		retryActivityResponseSaves() {
			if (
				responsesLoadStatus === REHEARSAL_ACTIVITY_RESPONSES_LOAD_STATUS.FAILED
			) {
				if (connected) loadActivityResponses();
				return;
			}
			retryFailedActivityResponseSaves();
		},
		updateActivityDraft(activityId: string, draftValue: string) {
			const activity = findActivity(activityId);
			if (isEditingLocked() || !activity) return;
			// A failed save of an older draft says nothing about this one.
			writeEntryState(activityId, {
				draftValue,
				draftEditedLocally: true,
				saveError: null,
			});
			scheduleActivityAutosave(activity);
			publish();
		},
		/** Saves a scheduled draft now, as when its field loses focus. */
		flushActivityDraftAutosave(activityId: string) {
			if (clearActivityAutosave(activityId)) {
				void saveActivityResponse(activityId);
			}
		},
		settleActivityDraftSaves,
		/** Whether leaving now could lose an answer the API does not hold. */
		hasUnsettledActivityDrafts() {
			const autosaveStatus = snapshot?.autosaveStatus;
			return (
				hasUnsettledSaves() ||
				(autosaveStatus !== REHEARSAL_ACTIVITY_AUTOSAVE_STATUS.IDLE &&
					autosaveStatus !== REHEARSAL_ACTIVITY_AUTOSAVE_STATUS.SAVED)
			);
		},
		/**
		 * Takes the Responses of a refreshed workspace snapshot, such as the one
		 * read after an Instructor review invalidates the page. Local edits are
		 * kept exactly as a load keeps them.
		 */
		mergeRehearsalSnapshotActivityResponses(
			responses: readonly ActivityResponse[],
		) {
			if (!connected) return;
			mergeLoadedActivityResponses(responses);
			publish();
		},
		/** Restores the persisted answers; a pending save is left to finish. */
		discardUnsavedActivityDrafts(activityIds: readonly string[]) {
			if (isEditingLocked()) return;
			for (const activityId of activityIds) {
				const entry = readEntryState(activityId);
				if (entry.pendingSave) continue;
				clearActivityAutosave(activityId);
				writeEntryState(activityId, {
					draftValue: entry.persistedResponse
						? convertActivityResponseToDraftValue(entry.persistedResponse)
						: "",
					saveError: null,
				});
			}
			publish();
		},
		finalizeRehearsal: finalizeRehearsalActivityWorkspace,
		/** The Student accepted ending the conversation; Finalize is sent. */
		confirmRehearsalConversationEnd() {
			if (
				finalizationPhase !==
				REHEARSAL_ACTIVITY_FINALIZATION_PHASE.AWAITING_CONVERSATION_END_CONFIRMATION
			) {
				return Promise.resolve();
			}
			return sendRehearsalFinalization(true);
		},
		/** The Student kept the conversation open; nothing was sent. */
		cancelRehearsalFinalization() {
			if (
				finalizationPhase !==
				REHEARSAL_ACTIVITY_FINALIZATION_PHASE.AWAITING_CONVERSATION_END_CONFIRMATION
			) {
				return;
			}
			finalizationPhase = REHEARSAL_ACTIVITY_FINALIZATION_PHASE.IDLE;
			publish();
		},
	};
}

export type RehearsalActivityWorkspace = ReturnType<
	typeof createRehearsalActivityWorkspace
>;
