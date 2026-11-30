/**
 * Rehearsal chat is an independent realtime output, not a subtitle for audio.
 * If TTS is slow or unavailable, the Stakeholder's response must still reach
 * the Student immediately over the `lk.transcription` data stream.
 */
export const LIVE_AGENT_ROOM_OUTPUT_OPTIONS = {
  syncTranscription: false,
} as const;
