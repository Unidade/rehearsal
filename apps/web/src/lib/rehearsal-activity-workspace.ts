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
import type { ActivityResponse } from "@rehearsal/shared/contracts/activity-response";
import { z } from "zod";
import type { RehearsalWorkspace } from "@/api/rehearsals";
import {
	narrowRehearsalApiDomainFailure,
	REHEARSAL_API_FAILURE_KIND,
	type RehearsalApiResult,
} from "@/lib/api-client";

type RehearsalWorkspaceActivity = RehearsalWorkspace["activities"][number];

/** Where one Activity's answer lives before Finalize sends it. */
export const REHEARSAL_ACTIVITY_DRAFT_STATUS = {
	UNANSWERED: "unanswered",
	/** A valid answer kept in this tab's storage; Finalize sends it. */
	STORED_ON_DEVICE: "stored_on_device",
	/** A valid answer the browser could not store; a reload would lose it. */
	PAGE_ONLY: "page_only",
	/** The answer the API already holds, unchanged here. */
	ALREADY_SENT: "already_sent",
} as const;
export type RehearsalActivityDraftStatus =
	(typeof REHEARSAL_ACTIVITY_DRAFT_STATUS)[keyof typeof REHEARSAL_ACTIVITY_DRAFT_STATUS];

export const REHEARSAL_ACTIVITY_FINALIZATION_PHASE = {
	IDLE: "idle",
	/** Every required Activity is answered; the Student still has to confirm. */
	AWAITING_CONFIRMATION: "awaiting_confirmation",
	FINALIZING: "finalizing",
	/** Accepted by the API; edits stay locked until the reloaded snapshot arrives. */
	FINALIZED: "finalized",
} as const;
export type RehearsalActivityFinalizationPhase =
	(typeof REHEARSAL_ACTIVITY_FINALIZATION_PHASE)[keyof typeof REHEARSAL_ACTIVITY_FINALIZATION_PHASE];

const REHEARSAL_ACTIVITY_FINALIZATION_FAILURE_MESSAGE =
	"Não foi possível finalizar a prática.";

export type RehearsalActivityWorkspaceEntry = {
	/** A free-text value or a selected option id; empty when nothing is chosen. */
	draftValue: string;
	status: RehearsalActivityDraftStatus;
	/**
	 * Feedback on the Response the API holds, shown only while the answer here
	 * is that Response. The API reveals it once the Rehearsal is read-only.
	 */
	feedback: ActivityResponse["feedback"];
};

/**
 * Entries and id lists keep their identity across publishes while their
 * content is unchanged, so a view subscribed to one Activity re-renders only
 * when that Activity changes.
 */
export type RehearsalActivityWorkspaceSnapshot = {
	entries: Readonly<Record<string, RehearsalActivityWorkspaceEntry>>;
	/** Activities whose answer here is valid, which Finalize sends. */
	answeredActivityCount: number;
	/** Required Activities with no valid answer here; the API stays the judge. */
	unansweredRequiredActivityIds: readonly string[];
	editingLocked: boolean;
	finalizationPhase: RehearsalActivityFinalizationPhase;
	finalizationError: string | null;
	/** Required Activities a Finalize attempt found unanswered, here or at the API. */
	missingActivityIds: readonly string[];
	/** False once this tab's storage refused the drafts; a reload would lose them. */
	draftStorageAvailable: boolean;
};

export type RehearsalActivityWorkspaceInputs = {
	activities: readonly RehearsalWorkspaceActivity[];
	/** Read-only Rehearsals show the API's answers and discard local drafts. */
	rehearsalReadOnly: boolean;
	activityResponseEditingAllowed: boolean;
};

type RehearsalActivityDraftStorage = Pick<
	Storage,
	"getItem" | "setItem" | "removeItem"
>;

const REHEARSAL_ACTIVITY_DRAFT_STORAGE_VERSION = 1;

export function buildRehearsalActivityDraftStorageKey(rehearsalId: string) {
	return `rehearsal:activity-drafts:${rehearsalId}`;
}

const StoredRehearsalActivityDraftsSchema = z.object({
	version: z.literal(REHEARSAL_ACTIVITY_DRAFT_STORAGE_VERSION),
	drafts: z.record(z.string(), z.string()),
});

/** Null when storage is blocked; an empty map when nothing usable is stored. */
function readStoredRehearsalActivityDrafts(
	storage: RehearsalActivityDraftStorage | null,
	key: string,
): Map<string, string> | null {
	if (!storage) return null;
	let raw: string | null;
	try {
		raw = storage.getItem(key);
	} catch {
		return null;
	}
	if (raw === null) return new Map();
	try {
		const parsed = StoredRehearsalActivityDraftsSchema.safeParse(
			JSON.parse(raw),
		);
		return new Map(parsed.success ? Object.entries(parsed.data.drafts) : []);
	} catch {
		return new Map();
	}
}

/** Whether the drafts are stored; quota or blocked storage answers false. */
function writeStoredRehearsalActivityDrafts(
	storage: RehearsalActivityDraftStorage | null,
	key: string,
	drafts: ReadonlyMap<string, string>,
) {
	if (!storage) return false;
	try {
		storage.setItem(
			key,
			JSON.stringify({
				version: REHEARSAL_ACTIVITY_DRAFT_STORAGE_VERSION,
				drafts: Object.fromEntries(drafts),
			}),
		);
		return true;
	} catch {
		return false;
	}
}

function clearStoredRehearsalActivityDrafts(
	storage: RehearsalActivityDraftStorage | null,
	key: string,
) {
	try {
		storage?.removeItem(key);
	} catch {
		// Nothing to clear when storage is unavailable.
	}
}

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

function readActivityResponseFeedbackInstant(response: ActivityResponse) {
	return response.feedback
		? Date.parse(response.feedback.assessedAt)
		: Number.NEGATIVE_INFINITY;
}

/**
 * Snapshots arrive in any order. A later revision wins; within one revision
 * the read carrying newer feedback wins, so a stale read never hides feedback.
 */
function selectNewerActivityResponse(
	current: ActivityResponse | undefined,
	candidate: ActivityResponse,
) {
	if (!current) return candidate;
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
		left.feedback === right.feedback
	);
}

/** Keeps the previous list when its content is unchanged. */
function reuseRehearsalActivityIdList(
	previous: readonly string[] | undefined,
	next: readonly string[],
): readonly string[] {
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
 * Owns the Student's Activity answers for one Rehearsal. Answers are drafts in
 * this tab's `sessionStorage`, keyed by the Rehearsal, so a reload restores
 * them; nothing reaches the API until the Student confirms Finalize.
 * Read-only views display only submitted answers and their feedback.
 */
export function createRehearsalActivityWorkspace(dependencies: {
	rehearsalId: string;
	/** This tab's storage, or null when the browser refuses it. */
	draftStorage: RehearsalActivityDraftStorage | null;
	finalizeRehearsal: (
		command: RehearsalFinalizationCommand,
	) => Promise<RehearsalApiResult<RehearsalFinalizationResult>>;
	/** Reads the server again after Finalize, or after an outcome is unknown. */
	reloadRehearsalWorkspace: () => void;
}) {
	const draftStorageKey = buildRehearsalActivityDraftStorageKey(
		dependencies.rehearsalId,
	);
	let inputs: RehearsalActivityWorkspaceInputs = {
		activities: [],
		rehearsalReadOnly: false,
		activityResponseEditingAllowed: false,
	};
	const serverResponses = new Map<string, ActivityResponse>();
	const localDrafts = new Map<string, string>();
	let storedDraftsRestored = false;
	let draftStorageAvailable = true;
	let finalizationPhase: RehearsalActivityFinalizationPhase =
		REHEARSAL_ACTIVITY_FINALIZATION_PHASE.IDLE;
	let finalizationError: string | null = null;
	let missingActivityIds: readonly string[] = [];

	const listeners = new Set<() => void>();
	let snapshot: RehearsalActivityWorkspaceSnapshot | null = null;
	snapshot = buildSnapshot();

	function findActivity(activityId: string) {
		return inputs.activities.find((activity) => activity.id === activityId);
	}

	function isEditingLocked() {
		return (
			inputs.rehearsalReadOnly ||
			!inputs.activityResponseEditingAllowed ||
			finalizationPhase !== REHEARSAL_ACTIVITY_FINALIZATION_PHASE.IDLE
		);
	}

	function readActivityDraftValue(activityId: string) {
		const serverResponse = serverResponses.get(activityId);
		if (inputs.rehearsalReadOnly) {
			return serverResponse
				? convertActivityResponseToDraftValue(serverResponse)
				: "";
		}
		return localDrafts.get(activityId) ?? "";
	}

	function readActivityDraftAnswer(activity: RehearsalWorkspaceActivity) {
		return buildRehearsalActivityAnswerFromDraft(
			activity,
			readActivityDraftValue(activity.id),
		);
	}

	function readActivityDraftStatus(
		activity: RehearsalWorkspaceActivity,
	): RehearsalActivityDraftStatus {
		if (readActivityDraftAnswer(activity) === null)
			return REHEARSAL_ACTIVITY_DRAFT_STATUS.UNANSWERED;
		if (inputs.rehearsalReadOnly)
			return REHEARSAL_ACTIVITY_DRAFT_STATUS.ALREADY_SENT;
		return draftStorageAvailable
			? REHEARSAL_ACTIVITY_DRAFT_STATUS.STORED_ON_DEVICE
			: REHEARSAL_ACTIVITY_DRAFT_STATUS.PAGE_ONLY;
	}

	function listUnansweredRequiredActivityIds() {
		return inputs.activities
			.filter(
				(activity) =>
					activity.required && readActivityDraftAnswer(activity) === null,
			)
			.map((activity) => activity.id);
	}

	function buildSnapshot(): RehearsalActivityWorkspaceSnapshot {
		const previous = snapshot;
		const entries: Record<string, RehearsalActivityWorkspaceEntry> = {};
		let answeredActivityCount = 0;
		for (const activity of inputs.activities) {
			const status = readActivityDraftStatus(activity);
			if (status !== REHEARSAL_ACTIVITY_DRAFT_STATUS.UNANSWERED) {
				answeredActivityCount += 1;
			}
			const nextEntry: RehearsalActivityWorkspaceEntry = {
				draftValue: readActivityDraftValue(activity.id),
				status,
				feedback:
					status === REHEARSAL_ACTIVITY_DRAFT_STATUS.ALREADY_SENT
						? (serverResponses.get(activity.id)?.feedback ?? null)
						: null,
			};
			const previousEntry = previous?.entries[activity.id];
			entries[activity.id] =
				previousEntry &&
				areRehearsalActivityWorkspaceEntriesEqual(previousEntry, nextEntry)
					? previousEntry
					: nextEntry;
		}
		return {
			entries,
			answeredActivityCount,
			unansweredRequiredActivityIds: reuseRehearsalActivityIdList(
				previous?.unansweredRequiredActivityIds,
				listUnansweredRequiredActivityIds(),
			),
			editingLocked: isEditingLocked(),
			finalizationPhase,
			finalizationError,
			missingActivityIds: reuseRehearsalActivityIdList(
				previous?.missingActivityIds,
				missingActivityIds,
			),
			draftStorageAvailable,
		};
	}

	function publish() {
		snapshot = buildSnapshot();
		for (const listener of listeners) listener();
	}

	/** Takes the stored drafts once, keeping only answers that still apply. */
	function restoreStoredActivityDrafts() {
		storedDraftsRestored = true;
		const stored = readStoredRehearsalActivityDrafts(
			dependencies.draftStorage,
			draftStorageKey,
		);
		if (stored === null) {
			draftStorageAvailable = false;
			return;
		}
		for (const [activityId, draftValue] of stored) {
			const activity = findActivity(activityId);
			if (!activity || localDrafts.has(activityId)) continue;
			if (
				activity.type === ACTIVITY_TYPE.SINGLE_CHOICE &&
				draftValue !== "" &&
				buildRehearsalActivityAnswerFromDraft(activity, draftValue) === null
			) {
				continue;
			}
			localDrafts.set(activityId, draftValue);
		}
	}

	function discardActivityDrafts() {
		localDrafts.clear();
		clearStoredRehearsalActivityDrafts(
			dependencies.draftStorage,
			draftStorageKey,
		);
	}

	function buildActivityFinalizationAnswers(): RehearsalFinalizationCommand["answers"] {
		return inputs.activities.flatMap((activity) => {
			const answer = readActivityDraftAnswer(activity);
			return answer ? [{ activityId: activity.id, answer }] : [];
		});
	}

	async function sendRehearsalFinalization() {
		finalizationPhase = REHEARSAL_ACTIVITY_FINALIZATION_PHASE.FINALIZING;
		publish();

		let result: RehearsalApiResult<RehearsalFinalizationResult> | null = null;
		try {
			result = await dependencies.finalizeRehearsal({
				// The Student confirmed in the dialog; the API needs it only while
				// the conversation is still open.
				confirmConversationEnd: true,
				answers: buildActivityFinalizationAnswers(),
			});
		} catch {
			result = null;
		}

		if (result?.ok) {
			finalizationPhase = REHEARSAL_ACTIVITY_FINALIZATION_PHASE.FINALIZED;
			discardActivityDrafts();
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
			finalizationError = null;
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
		getSnapshot: () => snapshot as RehearsalActivityWorkspaceSnapshot,
		subscribe(listener: () => void) {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},
		updateInputs(nextInputs: RehearsalActivityWorkspaceInputs) {
			inputs = nextInputs;
			if (inputs.rehearsalReadOnly) {
				finalizationPhase = REHEARSAL_ACTIVITY_FINALIZATION_PHASE.IDLE;
				discardActivityDrafts();
			} else if (!storedDraftsRestored && inputs.activities.length > 0) {
				restoreStoredActivityDrafts();
			}
			publish();
		},
		/** Takes the Responses of each workspace snapshot, with their feedback. */
		mergeRehearsalSnapshotActivityResponses(
			responses: readonly ActivityResponse[],
		) {
			for (const response of responses) {
				serverResponses.set(
					response.activityId,
					selectNewerActivityResponse(
						serverResponses.get(response.activityId),
						response,
					),
				);
			}
			publish();
		},
		/** Keeps the draft in memory and in this tab's storage; sends nothing. */
		updateActivityDraft(activityId: string, draftValue: string) {
			const activity = findActivity(activityId);
			if (isEditingLocked() || !activity) return;
			localDrafts.set(activityId, draftValue);
			draftStorageAvailable = writeStoredRehearsalActivityDrafts(
				dependencies.draftStorage,
				draftStorageKey,
				localDrafts,
			);
			if (
				missingActivityIds.includes(activityId) &&
				buildRehearsalActivityAnswerFromDraft(activity, draftValue) !== null
			) {
				missingActivityIds = missingActivityIds.filter(
					(identifier) => identifier !== activityId,
				);
			}
			publish();
		},
		/** Whether leaving now would lose an answer that only this page holds. */
		hasActivityDraftsOnlyInPage() {
			return Object.values(
				(snapshot as RehearsalActivityWorkspaceSnapshot).entries,
			).some(
				(entry) => entry.status === REHEARSAL_ACTIVITY_DRAFT_STATUS.PAGE_ONLY,
			);
		},
		/**
		 * Refuses while a required Activity has no valid answer here, flagging
		 * each one; otherwise asks the Student to confirm. Nothing is sent yet.
		 */
		finalizeRehearsal() {
			if (isEditingLocked()) return;
			finalizationError = null;
			missingActivityIds = listUnansweredRequiredActivityIds();
			if (missingActivityIds.length === 0) {
				finalizationPhase =
					REHEARSAL_ACTIVITY_FINALIZATION_PHASE.AWAITING_CONFIRMATION;
			}
			publish();
		},
		/** The Student confirmed; every valid answer is sent with Finalize. */
		confirmRehearsalFinalization() {
			if (
				finalizationPhase !==
				REHEARSAL_ACTIVITY_FINALIZATION_PHASE.AWAITING_CONFIRMATION
			) {
				return Promise.resolve();
			}
			return sendRehearsalFinalization();
		},
		/** The Student kept working; nothing was sent. */
		cancelRehearsalFinalization() {
			if (
				finalizationPhase !==
				REHEARSAL_ACTIVITY_FINALIZATION_PHASE.AWAITING_CONFIRMATION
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
