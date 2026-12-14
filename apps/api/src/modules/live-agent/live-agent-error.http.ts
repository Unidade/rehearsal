import { LIVE_AGENT_FAILURE_CODE } from '@rehearsal/shared'
import type { HttpErrorMessageResponse } from '@rehearsal/shared/contracts/http-error'
import type { LiveAgentHttpErrorResponse } from '@rehearsal/shared/contracts/live-agent'
import { StatusCodes } from 'http-status-codes'
import type { DomainHttpError } from '../../transport/domain-error.http.js'
import {
  LIVE_AGENT_ERROR_NAME,
  type LiveAgentRoomConfigurationMissingError,
  type LiveAgentSessionUnavailableError,
  type LiveAgentSpeechProfilePreviewNotConfiguredError,
  type LiveAgentSpeechProfilePreviewSynthesisFailedError,
  type LiveAgentVoiceProfileUnknownError,
} from './live-agent-error.js'

export type LiveAgentExpectedError =
  | LiveAgentRoomConfigurationMissingError
  | LiveAgentSessionUnavailableError
  | LiveAgentSpeechProfilePreviewNotConfiguredError
  | LiveAgentSpeechProfilePreviewSynthesisFailedError
  | LiveAgentVoiceProfileUnknownError

const LIVE_AGENT_EXPECTED_ERROR_NAMES: ReadonlySet<string> = new Set<string>(Object.values(LIVE_AGENT_ERROR_NAME))

export function isLiveAgentExpectedError(error: Error): error is LiveAgentExpectedError {
  return LIVE_AGENT_EXPECTED_ERROR_NAMES.has(error.name)
}

type LiveAgentHttpError = DomainHttpError<LiveAgentHttpErrorResponse | HttpErrorMessageResponse>

export function mapLiveAgentErrorToHttp(error: LiveAgentExpectedError): LiveAgentHttpError {
  return error.match<LiveAgentExpectedError, LiveAgentHttpError>({
    LiveAgentSessionUnavailableError: () => ({
      statusCode: StatusCodes.SERVICE_UNAVAILABLE,
      code: LIVE_AGENT_FAILURE_CODE.SERVICE_UNAVAILABLE,
      message: 'the live agent is unavailable',
      details: {},
    }),
    LiveAgentRoomConfigurationMissingError: () => ({
      statusCode: StatusCodes.CONFLICT,
      message: 'room has no rehearsal configuration',
    }),
    LiveAgentVoiceProfileUnknownError: () => ({
      statusCode: StatusCodes.BAD_REQUEST,
      message: 'unknown rehearsal voice profile',
    }),
    LiveAgentSpeechProfilePreviewNotConfiguredError: () => ({
      statusCode: StatusCodes.SERVICE_UNAVAILABLE,
      message: 'voice preview is not configured',
    }),
    LiveAgentSpeechProfilePreviewSynthesisFailedError: ({ providerStatus }) => {
      if (providerStatus === StatusCodes.UNAUTHORIZED || providerStatus === StatusCodes.FORBIDDEN) {
        return { statusCode: StatusCodes.SERVICE_UNAVAILABLE, message: 'voice preview is not configured' }
      }
      return { statusCode: StatusCodes.BAD_GATEWAY, message: 'voice preview could not be synthesized' }
    },
  })
}
