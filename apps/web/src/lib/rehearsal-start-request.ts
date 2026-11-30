export const REHEARSAL_START_REQUEST_ERROR =
	"Não foi possível confirmar o início da Rehearsal. Tente novamente.";

/** A lost response may still mean Start committed. Always read the server again. */
export async function submitRehearsalStartRequest({
	startRehearsal,
	refreshRehearsalSnapshot,
	reloadRehearsalPage,
}: {
	startRehearsal: () => Promise<{ ok: boolean }>;
	refreshRehearsalSnapshot: () => Promise<unknown>;
	reloadRehearsalPage: () => void;
}): Promise<string | null> {
	let error: string | null = null;
	try {
		if (!(await startRehearsal()).ok) error = REHEARSAL_START_REQUEST_ERROR;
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
