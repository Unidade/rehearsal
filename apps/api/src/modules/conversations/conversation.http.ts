import type { HttpErrorMessageResponse } from '@rehearsal/shared/contracts/http-error'
import { StatusCodes } from 'http-status-codes'
import type { DomainHttpError } from '../../transport/domain-error.http.js'
import {
  REHEARSAL_MESSAGE_HTTP_ERROR_CODE,
  type RehearsalMessageHttpErrorResponse,
} from '@rehearsal/shared/contracts/conversation'
import {
  STAKEHOLDER_CONVERSATION_ERROR_NAME,
  type StakeholderModelNotConfiguredError,
  type StakeholderReplyEmptyError,
  type StakeholderReplyGenerationFailedError,
  type RehearsalMessageIdentityConflictError,
} from './stakeholder-conversation-error.js'

export type StakeholderConversationExpectedError =
  | StakeholderModelNotConfiguredError
  | StakeholderReplyEmptyError
  | StakeholderReplyGenerationFailedError
  | RehearsalMessageIdentityConflictError

const STAKEHOLDER_CONVERSATION_EXPECTED_ERROR_NAMES: ReadonlySet<string> =
  new Set<string>(Object.values(STAKEHOLDER_CONVERSATION_ERROR_NAME))

export function isStakeholderConversationExpectedError(
  error: Error,
): error is StakeholderConversationExpectedError {
  return STAKEHOLDER_CONVERSATION_EXPECTED_ERROR_NAMES.has(error.name)
}

export function mapStakeholderConversationErrorToHttp(
  error: StakeholderConversationExpectedError,
): DomainHttpError<
  HttpErrorMessageResponse | RehearsalMessageHttpErrorResponse
> {
  return error.match<
    StakeholderConversationExpectedError,
    DomainHttpError<
      HttpErrorMessageResponse | RehearsalMessageHttpErrorResponse
    >
  >({
    RehearsalMessageIdentityConflictError: (matchedError) => ({
      statusCode: StatusCodes.CONFLICT,
      code: REHEARSAL_MESSAGE_HTTP_ERROR_CODE.IDENTITY_CONFLICT,
      message: 'the message identity already names different Evidence',
      details: { rehearsalId: matchedError.rehearsalId },
    }),
    StakeholderModelNotConfiguredError: () => ({
      statusCode: StatusCodes.SERVICE_UNAVAILABLE,
      message: 'AI is not configured',
    }),
    StakeholderReplyEmptyError: () => ({
      statusCode: StatusCodes.BAD_GATEWAY,
      message: 'AI returned an empty response',
    }),
    StakeholderReplyGenerationFailedError: () => ({
      statusCode: StatusCodes.BAD_GATEWAY,
      message: 'AI failed to generate a response',
    }),
  })
}
