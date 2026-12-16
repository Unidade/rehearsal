import {
	REHEARSAL_LIFECYCLE_HTTP_ERROR_CODE,
	RehearsalLifecycleHttpErrorResponseSchema,
} from "@rehearsal/shared/contracts/rehearsal";
import {
	narrowRehearsalApiDomainFailure,
	type RehearsalApiResult,
} from "@/lib/api-client";

export const REHEARSAL_START_REQUEST_ERROR =
	"Não foi possível confirmar o início da Rehearsal. Tente novamente.";
export const REHEARSAL_START_STUDENT_CONVERSATION_ALREADY_ACTIVE_ERROR =
	"Você já tem uma conversa em andamento em outra Rehearsal. Conclua aquela conversa ou aguarde o tempo dela acabar para começar esta.";

function describeRehearsalStartFailure(
	result: RehearsalApiResult<unknown>,
): string | null {
	if (result.ok) return null;
	const lifecycleFailure = narrowRehearsalApiDomainFailure(
		result.failure,
		RehearsalLifecycleHttpErrorResponseSchema,
	);
	return lifecycleFailure?.code ===
		REHEARSAL_LIFECYCLE_HTTP_ERROR_CODE.STUDENT_CONVERSATION_ALREADY_ACTIVE
		? REHEARSAL_START_STUDENT_CONVERSATION_ALREADY_ACTIVE_ERROR
		: REHEARSAL_START_REQUEST_ERROR;
}

/** A lost response may still mean Start committed. Always read the server again. */
export async function submitRehearsalStartRequest({
	startRehearsal,
	refreshRehearsalSnapshot,
	reloadRehearsalPage,
}: {
	startRehearsal: () => Promise<RehearsalApiResult<unknown>>;
	refreshRehearsalSnapshot: () => Promise<unknown>;
	reloadRehearsalPage: () => void;
}): Promise<string | null> {
	let error: string | null = null;
	try {
		error = describeRehearsalStartFailure(await startRehearsal());
	} catch {
		error = REHEARSAL_START_REQUEST_ERROR;
	}
	try {
		await refreshRehearsalSnapshot();
	} catch {
		// The server may already be counting time; do not keep a stale Ready view.
		reloadRehearsalPage();
	}
	return error;
}
