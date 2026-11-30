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
	UNSAVED: "unsaved",
	SAVING: "saving",
	SAVE_FAILED: "save_failed",
	SAVED: "saved",
} as const;
export type RehearsalActivityDraftStatus =
	(typeof REHEARSAL_ACTIVITY_DRAFT_STATUS)[keyof typeof REHEARSAL_ACTIVITY_DRAFT_STATUS];

export const REHEARSAL_ACTIVITY_FINALIZATION_PHASE = {
	IDLE: "idle",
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
	/** The draft is a valid answer and no save of this Activity is in flight. */
	saveAvailable: boolean;
	/**
	 * Feedback on the persisted Response, as far as the API lets the Student
	 * see it: automatic feedback only once the Rehearsal is read-only and the
	 * Room shows it, Instructor feedback whenever it exists.
	 */
	feedback: ActivityResponse["feedback"];
};

export type RehearsalActivityWorkspaceSnapshot = {
	responsesLoadStatus: RehearsalActivityResponsesLoadStatus;
	responsesLoadError: string | null;
	entries: Readonly<Record<string, RehearsalActivityWorkspaceEntry>>;
	persistedResponseCount: number;
	editingLocked: boolean;
	finalizationPhase: RehearsalActivityFinalizationPhase;
	/** Current blockers; empty when Finalize may be sent. */
	finalizationBlockers: readonly RehearsalActivityFinalizationBlocker[];
	/** Activities with changes no save covers, to save or discard before Finalize. */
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
	saveError: string | null;
};

const EMPTY_REHEARSAL_ACTIVITY_ENTRY_STATE: RehearsalActivityEntryState = {
	draftValue: "",
	draftEditedLocally: false,
	persistedResponse: null,
	pendingSave: null,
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

/** The draft is exactly what its in-flight save submitted. */
function isRehearsalActivityDraftPendingSave(
	activity: RehearsalWorkspaceActivity,
	entry: RehearsalActivityEntryState,
) {
	const answer = buildRehearsalActivityAnswerFromDraft(
		activity,
		entry.draftValue,
	);
	return (
		entry.pendingSave !== null &&
		answer !== null &&
		areRehearsalActivityAnswersEqual(answer, entry.pendingSave.submittedAnswer)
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

/**
 * Owns the Student's Activity drafts for one Rehearsal: each Activity keeps
 * its editable answer, its last persisted Response, its pending save, and its
 * save error. Different Activities save independently; a second save of the
 * same Activity is refused while one is in flight. Completions apply only to
 * the request and connection generation that started them, so a stale answer
 * can neither clear a newer pending save nor replace a newer draft.
 *
 * Finalize is sent only when every Response is known, no save is pending, and
 * no draft differs from what the API holds: saving or explicitly discarding
 * comes first, so Finalize never silently locks an older answer. The API stays
 * the judge of required Activities, capabilities, and lifecycle.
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
	confirmConversationEnd: () => boolean;
	/** Reads the server again after Finalize, or after an outcome is unknown. */
	reloadRehearsalWorkspace: () => void;
}) {
	let inputs: RehearsalActivityWorkspaceInputs = {
		activities: [],
		activityResponseEditingAllowed: false,
		finalizationRequiresConversationEndConfirmation: false,
	};
	const entryStates = new Map<string, RehearsalActivityEntryState>();
	let responsesLoadStatus: RehearsalActivityResponsesLoadStatus =
		REHEARSAL_ACTIVITY_RESPONSES_LOAD_STATUS.LOADING;
	let responsesLoadError: string | null = null;
	let finalizationPhase: RehearsalActivityFinalizationPhase =
		REHEARSAL_ACTIVITY_FINALIZATION_PHASE.IDLE;
	let finalizationAttemptBlocked = false;
	let finalizationError: string | null = null;
	let missingActivityIds: readonly string[] = [];

	let connectionGeneration = 0;
	let connected = false;
	let responsesListing: AbortController | null = null;
	let nextSaveRequestId = 0;

	const listeners = new Set<() => void>();
	let snapshot = buildSnapshot();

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

	function isEditingLocked() {
		return (
			!inputs.activityResponseEditingAllowed ||
			finalizationPhase !== REHEARSAL_ACTIVITY_FINALIZATION_PHASE.IDLE
		);
	}

	function buildSnapshot(): RehearsalActivityWorkspaceSnapshot {
		const editingLocked = isEditingLocked();
		const entries: Record<string, RehearsalActivityWorkspaceEntry> = {};
		const unsavedActivityIds: string[] = [];
		let persistedResponseCount = 0;
		let savePending = false;
		for (const activity of inputs.activities) {
			const entry = readEntryState(activity.id);
			const unsaved = isRehearsalActivityDraftUnsaved(activity, entry);
			if (unsaved && !isRehearsalActivityDraftPendingSave(activity, entry)) {
				unsavedActivityIds.push(activity.id);
			}
			if (entry.persistedResponse) persistedResponseCount += 1;
			if (entry.pendingSave) savePending = true;
			entries[activity.id] = {
				draftValue: entry.draftValue,
				status: entry.pendingSave
					? REHEARSAL_ACTIVITY_DRAFT_STATUS.SAVING
					: unsaved && entry.saveError
						? REHEARSAL_ACTIVITY_DRAFT_STATUS.SAVE_FAILED
						: unsaved
							? REHEARSAL_ACTIVITY_DRAFT_STATUS.UNSAVED
							: entry.persistedResponse
								? REHEARSAL_ACTIVITY_DRAFT_STATUS.SAVED
								: REHEARSAL_ACTIVITY_DRAFT_STATUS.UNANSWERED,
				saveError: entry.saveError,
				unsaved,
				saveAvailable:
					!editingLocked &&
					entry.pendingSave === null &&
					unsaved &&
					buildRehearsalActivityAnswerFromDraft(activity, entry.draftValue) !==
						null,
				feedback: entry.persistedResponse?.feedback ?? null,
			};
		}
		const finalizationBlockers: RehearsalActivityFinalizationBlocker[] = [];
		if (
			responsesLoadStatus !== REHEARSAL_ACTIVITY_RESPONSES_LOAD_STATUS.LOADED
		) {
			finalizationBlockers.push(
				REHEARSAL_ACTIVITY_FINALIZATION_BLOCKER.RESPONSES_NOT_LOADED,
			);
		}
		if (savePending) {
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
			persistedResponseCount,
			editingLocked,
			finalizationPhase,
			finalizationBlockers,
			unsavedActivityIds,
			finalizationAttemptBlocked:
				finalizationAttemptBlocked && finalizationBlockers.length > 0,
			finalizationError,
			missingActivityIds,
		};
	}

	function publish() {
		snapshot = buildSnapshot();
		// Once the blockers clear, a later edit does not resurface the refusal.
		if (snapshot.finalizationBlockers.length === 0) {
			finalizationAttemptBlocked = false;
		}
		for (const listener of listeners) listener();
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

	async function saveActivityResponse(activityId: string) {
		const activity = findActivity(activityId);
		const entry = readEntryState(activityId);
		if (!activity || isEditingLocked() || entry.pendingSave) return;
		const submittedAnswer = buildRehearsalActivityAnswerFromDraft(
			activity,
			entry.draftValue,
		);
		if (submittedAnswer === null) return;

		const generation = connectionGeneration;
		nextSaveRequestId += 1;
		const requestId = nextSaveRequestId;
		writeEntryState(activityId, {
			pendingSave: { requestId, submittedAnswer },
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
		if (
			generation !== connectionGeneration ||
			readEntryState(activityId).pendingSave?.requestId !== requestId
		) {
			return;
		}
		if (result?.ok) {
			writeEntryState(activityId, {
				pendingSave: null,
				persistedResponse: result.data,
			});
			missingActivityIds = missingActivityIds.filter(
				(identifier) => identifier !== activityId,
			);
		} else {
			writeEntryState(activityId, {
				pendingSave: null,
				saveError:
					result?.failure.message ?? REHEARSAL_ACTIVITY_SAVE_FAILURE_MESSAGE,
			});
		}
		publish();
	}

	async function finalizeRehearsalActivityWorkspace() {
		if (
			finalizationPhase !== REHEARSAL_ACTIVITY_FINALIZATION_PHASE.IDLE ||
			!inputs.activityResponseEditingAllowed
		) {
			return;
		}
		if (buildSnapshot().finalizationBlockers.length > 0) {
			finalizationAttemptBlocked = true;
			publish();
			return;
		}
		const confirmConversationEnd =
			inputs.finalizationRequiresConversationEndConfirmation;
		if (confirmConversationEnd && !dependencies.confirmConversationEnd()) {
			return;
		}

		const generation = connectionGeneration;
		finalizationPhase = REHEARSAL_ACTIVITY_FINALIZATION_PHASE.FINALIZING;
		finalizationAttemptBlocked = false;
		finalizationError = null;
		missingActivityIds = [];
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

	return {
		getSnapshot: () => snapshot,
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
		/** Invalidates every in-flight completion and aborts the load. */
		disconnect() {
			if (!connected) return;
			connected = false;
			connectionGeneration += 1;
			responsesListing?.abort();
			responsesListing = null;
			for (const activityId of entryStates.keys()) {
				writeEntryState(activityId, { pendingSave: null });
			}
			if (
				finalizationPhase === REHEARSAL_ACTIVITY_FINALIZATION_PHASE.FINALIZING
			) {
				finalizationPhase = REHEARSAL_ACTIVITY_FINALIZATION_PHASE.IDLE;
			}
		},
		retryActivityResponsesLoad() {
			if (
				connected &&
				responsesLoadStatus === REHEARSAL_ACTIVITY_RESPONSES_LOAD_STATUS.FAILED
			) {
				loadActivityResponses();
			}
		},
		updateActivityDraft(activityId: string, draftValue: string) {
			if (isEditingLocked() || !findActivity(activityId)) return;
			writeEntryState(activityId, { draftValue, draftEditedLocally: true });
			publish();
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
		saveActivityResponse,
		/** Restores the persisted answers; a pending save is left to finish. */
		discardUnsavedActivityDrafts(activityIds: readonly string[]) {
			if (isEditingLocked()) return;
			for (const activityId of activityIds) {
				const entry = readEntryState(activityId);
				if (entry.pendingSave) continue;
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
	};
}

export type RehearsalActivityWorkspace = ReturnType<
	typeof createRehearsalActivityWorkspace
>;
