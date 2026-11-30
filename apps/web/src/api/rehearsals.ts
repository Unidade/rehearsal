import {
	ActivityResponseListSchema,
	type ActivityResponseSaveCommand,
	ActivityResponseSchema,
} from "@rehearsal/shared/contracts/activity-response";
import {
	type TypedStakeholderTurnCommand,
	TypedStakeholderTurnResultSchema,
} from "@rehearsal/shared/contracts/conversation";
import { CHAT_ROLE } from "@rehearsal/shared";
import {
	LiveAgentBrowserSessionSchema,
	type LiveAgentAttachmentCommand,
} from "@rehearsal/shared/contracts/live-agent";
import {
	REHEARSAL_LIFECYCLE_HTTP_ERROR_CODE,
	type RehearsalEntry,
	type RehearsalEntryCommand,
	RehearsalClockSchema,
	RehearsalEntrySchema,
	type RehearsalFinalizationCommand,
	RehearsalFinalizationResultSchema,
	type RehearsalLifecycleHttpErrorResponse,
	RehearsalLifecycleHttpErrorResponseSchema,
	type RehearsalStartCommand,
} from "@rehearsal/shared/contracts/rehearsal";
import {
	narrowRehearsalApiDomainFailure,
	type RehearsalApiFailure,
	requestRehearsalApi,
} from "@/lib/api-client";
import type { ChatMessage } from "@/stores/chat-store";

const rehearsalPath = (rehearsalId: string) =>
	`/api/rehearsals/${encodeURIComponent(rehearsalId)}` as const;

/**
 * Resolves an Invitation code or a Rehearsal id into the Student's workspace.
 * An Invitation code may create the Rehearsal, so only the join form sends one;
 * the workspace loader sends the Rehearsal id, which only reads.
 */
export function enterRehearsal(
	key: RehearsalEntryCommand["key"],
	signal?: AbortSignal,
) {
	return requestRehearsalApi({
		method: "POST",
		path: "/api/rehearsals/entry",
		body: { key } satisfies RehearsalEntryCommand,
		responseSchema: RehearsalEntrySchema,
		signal,
	});
}

export type RehearsalWorkspace = RehearsalEntry["workspace"];
export type RehearsalOnboardingSnapshot = RehearsalEntry["onboarding"];
export type RehearsalWorkspaceSnapshot = Omit<RehearsalEntry, "messages"> & {
	messages: ChatMessage[];
};

/**
 * The workspace loader answers with a Rehearsal or with the reason it cannot
 * be opened. Only the API decides that a persisted Rehearsal is unusable; the
 * page renders that verdict instead of re-deriving it from lifecycle fields.
 */
export type RehearsalLifecycleSnapshotCorruptedFailure = Extract<
	RehearsalLifecycleHttpErrorResponse,
	{
		code: typeof REHEARSAL_LIFECYCLE_HTTP_ERROR_CODE.LIFECYCLE_SNAPSHOT_CORRUPTED;
	}
>;
export type RehearsalWorkspaceSnapshotResult =
	| { ok: true; rehearsal: RehearsalWorkspaceSnapshot }
	| { ok: false; corruptedFailure: RehearsalLifecycleSnapshotCorruptedFailure }
	| { ok: false; corruptedFailure: null; failure: RehearsalApiFailure };

/** Reads the Student's workspace by Rehearsal id; never creates a Rehearsal. */
export async function getRehearsalWorkspaceSnapshot(
	rehearsalId: string,
	signal?: AbortSignal,
): Promise<RehearsalWorkspaceSnapshotResult> {
	const entry = await enterRehearsal(rehearsalId, signal);
	if (!entry.ok) {
		const lifecycleFailure = narrowRehearsalApiDomainFailure(
			entry.failure,
			RehearsalLifecycleHttpErrorResponseSchema,
		);
		if (
			lifecycleFailure?.code ===
			REHEARSAL_LIFECYCLE_HTTP_ERROR_CODE.LIFECYCLE_SNAPSHOT_CORRUPTED
		) {
			return { ok: false, corruptedFailure: lifecycleFailure };
		}
		return { ok: false, corruptedFailure: null, failure: entry.failure };
	}
	return {
		ok: true,
		rehearsal: {
			...entry.data,
			// System messages are prompt scaffolding, not transcript.
			messages: entry.data.messages.flatMap((message) =>
				message.role === CHAT_ROLE.USER || message.role === CHAT_ROLE.ASSISTANT
					? [{ ...message, role: message.role }]
					: [],
			),
		},
	};
}

/** The Student's explicit Start; everything before it consumes no conversation time. */
export function startRehearsal(
	rehearsalId: string,
	command: RehearsalStartCommand,
) {
	return requestRehearsalApi({
		method: "POST",
		path: `${rehearsalPath(rehearsalId)}/start`,
		body: command,
		responseSchema: RehearsalClockSchema,
	});
}

/**
 * The sole completion action. Finalizing during Conversing requires the
 * Student's explicit confirmation that Stakeholder interaction ends now.
 */
export function finalizeRehearsal(
	rehearsalId: string,
	command: RehearsalFinalizationCommand,
) {
	return requestRehearsalApi({
		method: "POST",
		path: `${rehearsalPath(rehearsalId)}/finalization`,
		body: command,
		responseSchema: RehearsalFinalizationResultSchema,
	});
}

export function listRehearsalActivityResponses(
	rehearsalId: string,
	signal?: AbortSignal,
) {
	return requestRehearsalApi({
		path: `${rehearsalPath(rehearsalId)}/activity-responses`,
		responseSchema: ActivityResponseListSchema,
		signal,
	});
}

export function saveRehearsalActivityResponse(
	rehearsalId: string,
	command: ActivityResponseSaveCommand,
) {
	return requestRehearsalApi({
		method: "POST",
		path: `${rehearsalPath(rehearsalId)}/activity-responses`,
		body: command,
		responseSchema: ActivityResponseSchema,
	});
}

export function conductTypedStakeholderTurn(
	rehearsalId: string,
	command: TypedStakeholderTurnCommand,
) {
	return requestRehearsalApi({
		method: "POST",
		path: `${rehearsalPath(rehearsalId)}/messages`,
		body: command,
		responseSchema: TypedStakeholderTurnResultSchema,
	});
}

/**
 * Opens the Rehearsal's voice session. The API admits the Rehearsal, opens the
 * LiveKit room, and dispatches the Agent; the answer carries only what the
 * browser needs to join. A deliberate retry names the attempt it gives up on,
 * so the API records a new attempt instead of reattaching to a room the Agent
 * has left.
 */
export function acquireRehearsalLiveAttachment(
	rehearsalId: string,
	command: LiveAgentAttachmentCommand = {},
) {
	return requestRehearsalApi({
		method: "POST",
		path: `${rehearsalPath(rehearsalId)}/live-attachment`,
		body: command,
		responseSchema: LiveAgentBrowserSessionSchema,
	});
}

/** The live invalidation stream; SSE payloads are invalidations, never state. */
export function getRehearsalLiveEventsPath(rehearsalId: string) {
	return `${rehearsalPath(rehearsalId)}/events` as const;
}
