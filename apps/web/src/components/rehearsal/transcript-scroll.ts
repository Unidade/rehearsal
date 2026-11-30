const REHEARSAL_TRANSCRIPT_LATEST_THRESHOLD_PX = 72;

/** Whether streamed transcript updates may continue to follow the latest turn. */
export function isRehearsalTranscriptViewportFollowingLatest(viewport: {
	scrollHeight: number;
	scrollTop: number;
	clientHeight: number;
}): boolean {
	const distanceFromLatest =
		viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight;
	return distanceFromLatest <= REHEARSAL_TRANSCRIPT_LATEST_THRESHOLD_PX;
}
