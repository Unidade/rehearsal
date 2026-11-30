import { APIStatusError } from '@livekit/agents';
import type { voice } from '@livekit/agents';
import {
  LIVE_AGENT_FAILURE_CODE,
  LIVE_AGENT_FAILURE_STAGE,
  type LiveAgentFailure,
  type LiveAgentFailureStage,
  type LiveAgentPipelineFailureCode,
} from '@rehearsal/shared';

const CREDIT_EXHAUSTION_PATTERN =
  /credit|balance|billing|quota|resource[_ -]?exhausted|insufficient/i;

/**
 * Not every plugin raises `APIStatusError`. The Fish Audio TTS opens a
 * websocket, and a refused handshake arrives as a plain connection error with
 * the status only in the text — `Fish Audio websocket failed: Unexpected
 * server response: 402`. Read before this existed, that 402 was classified as
 * a generic outage, and the Student was told to retry something that could
 * never succeed.
 */
const HANDSHAKE_STATUS_PATTERN = /\b(?:response|status)(?:\s+code)?:?\s+(\d{3})\b/i;

function readProviderStatusCode(error: Error): number | null {
  if (error instanceof APIStatusError && error.statusCode) return error.statusCode;
  const matched = HANDSHAKE_STATUS_PATTERN.exec(error.message);
  if (!matched) return null;
  const statusCode = Number(matched[1]);
  return statusCode >= 400 && statusCode <= 599 ? statusCode : null;
}

function stringifyProviderError(error: Error): string {
  if (error instanceof APIStatusError) {
    return `${error.message} ${JSON.stringify(error.body)}`;
  }
  return error.message;
}

/**
 * Translate provider-specific SDK failures once, inside the Agent plane.
 * Provider response bodies stay in worker logs; only a stable Rehearsal code
 * crosses LiveKit to the browser.
 */
export function classifyLiveAgentPipelineFailure(error: Error): LiveAgentFailure & { code: LiveAgentPipelineFailureCode } {
  const statusCode = readProviderStatusCode(error);
  if (statusCode !== null) {
    const providerMessage = stringifyProviderError(error);
    if (
      statusCode === 402 ||
      (statusCode === 429 && CREDIT_EXHAUSTION_PATTERN.test(providerMessage))
    ) {
      return { code: LIVE_AGENT_FAILURE_CODE.PROVIDER_CREDITS_EXHAUSTED };
    }
    if (statusCode === 401 || statusCode === 403) {
      return { code: LIVE_AGENT_FAILURE_CODE.PROVIDER_CONFIGURATION_INVALID };
    }
  }
  return { code: LIVE_AGENT_FAILURE_CODE.PROVIDER_UNAVAILABLE };
}

type LiveAgentSessionError = voice.ErrorEvent['error'];

/** The pipeline stage an SDK error event belongs to. */
export function resolveLiveAgentFailureStage(error: LiveAgentSessionError): LiveAgentFailureStage {
  switch (error.type) {
    case 'stt_error':
      return LIVE_AGENT_FAILURE_STAGE.SPEECH_TO_TEXT;
    case 'llm_error':
    case 'realtime_model_error':
      return LIVE_AGENT_FAILURE_STAGE.LANGUAGE_MODEL;
    case 'tts_error':
      return LIVE_AGENT_FAILURE_STAGE.TEXT_TO_SPEECH;
    case 'interruption_detection_error':
      return LIVE_AGENT_FAILURE_STAGE.INTERRUPTION_DETECTION;
  }
}
