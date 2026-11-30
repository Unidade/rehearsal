import { TaggedError } from 'better-result'

export const LIVE_AGENT_ERROR_NAME = {
  SESSION_UNAVAILABLE: 'LiveAgentSessionUnavailableError',
  ROOM_CONFIGURATION_MISSING: 'LiveAgentRoomConfigurationMissingError',
  VOICE_PROFILE_UNKNOWN: 'LiveAgentVoiceProfileUnknownError',
  SPEECH_PROFILE_PREVIEW_NOT_CONFIGURED: 'LiveAgentSpeechProfilePreviewNotConfiguredError',
  SPEECH_PROFILE_PREVIEW_SYNTHESIS_FAILED: 'LiveAgentSpeechProfilePreviewSynthesisFailedError',
} as const

export class LiveAgentSessionUnavailableError extends TaggedError(
  LIVE_AGENT_ERROR_NAME.SESSION_UNAVAILABLE,
)<{ operation: 'open-session' | 'close-session' | 'read-session-setup'; cause: unknown }> {}

/** A Room without a Stakeholder configuration has nothing for the Agent to speak as. */
export class LiveAgentRoomConfigurationMissingError extends TaggedError(
  LIVE_AGENT_ERROR_NAME.ROOM_CONFIGURATION_MISSING,
)<{ roomId: string }> {}

/** Authoring named a voice profile outside the catalogue. */
export class LiveAgentVoiceProfileUnknownError extends TaggedError(
  LIVE_AGENT_ERROR_NAME.VOICE_PROFILE_UNKNOWN,
)<{ profileId: string }> {}

/** The deployment has no text-to-speech credential, so no voice can be previewed. */
export class LiveAgentSpeechProfilePreviewNotConfiguredError extends TaggedError(
  LIVE_AGENT_ERROR_NAME.SPEECH_PROFILE_PREVIEW_NOT_CONFIGURED,
)<{ provider: string }> {}

/** The text-to-speech provider refused, timed out, or answered without audio. */
export class LiveAgentSpeechProfilePreviewSynthesisFailedError extends TaggedError(
  LIVE_AGENT_ERROR_NAME.SPEECH_PROFILE_PREVIEW_SYNTHESIS_FAILED,
)<{ provider: string; providerStatus: number | null; cause: unknown }> {}
