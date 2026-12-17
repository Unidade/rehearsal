import { z } from "zod";

/** Stable failures that may cross the Agent/API/browser seams. */
export const LIVE_AGENT_FAILURE_CODE = {
	SERVICE_UNAVAILABLE: "LIVE_AGENT_SERVICE_UNAVAILABLE",
	PROVIDER_CREDITS_EXHAUSTED: "LIVE_AGENT_PROVIDER_CREDITS_EXHAUSTED",
	PROVIDER_CONFIGURATION_INVALID: "LIVE_AGENT_PROVIDER_CONFIGURATION_INVALID",
	PROVIDER_UNAVAILABLE: "LIVE_AGENT_PROVIDER_UNAVAILABLE",
	MICROPHONE_UNAVAILABLE: "LIVE_AGENT_MICROPHONE_UNAVAILABLE",
	CONNECTION_FAILED: "LIVE_AGENT_CONNECTION_FAILED",
	CONNECTION_LOST: "LIVE_AGENT_CONNECTION_LOST",
	/** The Agent could not build or start the recorded speech pipeline. */
	STARTUP_FAILED: "LIVE_AGENT_STARTUP_FAILED",
	/** A spoken turn could not be stored, so continuing would lose Evidence. */
	TRANSCRIPT_PERSISTENCE_FAILED: "LIVE_AGENT_TRANSCRIPT_PERSISTENCE_FAILED",
} as const;

export const LiveAgentFailureCodeSchema = z.enum(LIVE_AGENT_FAILURE_CODE);
export type LiveAgentFailureCode = z.infer<typeof LiveAgentFailureCodeSchema>;

/**
 * Where a terminal Agent failure happened. Together with the code it separates
 * a startup or configuration error, a provider rejecting the request, a
 * generation failure, and a transcript that could not be stored.
 */
export const LIVE_AGENT_FAILURE_STAGE = {
	STARTUP: "startup",
	SPEECH_TO_TEXT: "speech_to_text",
	LANGUAGE_MODEL: "language_model",
	TEXT_TO_SPEECH: "text_to_speech",
	INTERRUPTION_DETECTION: "interruption_detection",
	TRANSCRIPT_PERSISTENCE: "transcript_persistence",
} as const;

export const LiveAgentFailureStageSchema = z.enum(LIVE_AGENT_FAILURE_STAGE);
export type LiveAgentFailureStage = z.infer<typeof LiveAgentFailureStageSchema>;

/** The codes an Agent may report for its own pipeline; connection codes are browser-observed. */
export const LIVE_AGENT_PIPELINE_FAILURE_CODES = [
	LIVE_AGENT_FAILURE_CODE.PROVIDER_CREDITS_EXHAUSTED,
	LIVE_AGENT_FAILURE_CODE.PROVIDER_CONFIGURATION_INVALID,
	LIVE_AGENT_FAILURE_CODE.PROVIDER_UNAVAILABLE,
	LIVE_AGENT_FAILURE_CODE.STARTUP_FAILED,
	LIVE_AGENT_FAILURE_CODE.TRANSCRIPT_PERSISTENCE_FAILED,
] as const;

export const LiveAgentPipelineFailureCodeSchema = z.enum(LIVE_AGENT_PIPELINE_FAILURE_CODES);
export type LiveAgentPipelineFailureCode = z.infer<typeof LiveAgentPipelineFailureCodeSchema>;

export const LiveAgentFailureSchema = z.object({
	code: LiveAgentFailureCodeSchema,
	/** Present when the Agent reported the failure for one pipeline stage. */
	stage: LiveAgentFailureStageSchema.optional(),
	correlationId: z.uuid().optional(),
});
export type LiveAgentFailure = z.infer<typeof LiveAgentFailureSchema>;

/** Agent participant attribute used for terminal pipeline failures. */
export const LIVE_AGENT_SPEECH_ATTRIBUTE = "rehearsal.live_agent.speech";
export const LIVE_AGENT_FAILURE_ATTRIBUTE = "rehearsal.live_agent.failure";
/**
 * The Student's browser sends one text stream on this topic to the Agent once
 * it plays the Agent's audio, so the opening line is not spoken into a track
 * the browser has not attached yet.
 */
export const LIVE_AGENT_STUDENT_PLAYBACK_TOPIC =
	"rehearsal.live_agent.student_playback";

export const LiveAgentJobMetadataSchema = z.object({
	liveSessionId: z.string().min(1),
	rehearsalId: z.string().min(1),
	participantIdentity: z.string().min(1),
	liveAgentSessionToken: z.string().min(1),
});
export type LiveAgentJobMetadata = z.infer<typeof LiveAgentJobMetadataSchema>;

export function serializeLiveAgentFailure(failure: LiveAgentFailure): string {
	return JSON.stringify(LiveAgentFailureSchema.parse(failure));
}

export function parseLiveAgentFailure(value: string | undefined) {
	if (!value) return null;
	try {
		const result = LiveAgentFailureSchema.safeParse(JSON.parse(value));
		return result.success ? result.data : null;
	} catch {
		return null;
	}
}
