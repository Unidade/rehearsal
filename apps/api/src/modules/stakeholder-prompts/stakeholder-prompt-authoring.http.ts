import {
  STAKEHOLDER_PROMPT_AUTHORING_HTTP_ERROR_CODE,
  type StakeholderPromptAuthoringHttpErrorResponse,
} from '@rehearsal/shared/contracts/stakeholder-prompt-authoring'
import { StatusCodes } from 'http-status-codes'
import type { DomainHttpError } from '../../transport/domain-error.http.js'
import {
  STAKEHOLDER_PROMPT_AUTHORING_ERROR_NAME,
  type StakeholderPromptAuthoringGenerationFailedError,
  type StakeholderPromptAuthoringInvalidResponseError,
  type StakeholderPromptAuthoringProviderUnavailableError,
} from './stakeholder-prompt-authoring.service.js'

export type StakeholderPromptAuthoringExpectedError =
  | StakeholderPromptAuthoringProviderUnavailableError
  | StakeholderPromptAuthoringGenerationFailedError
  | StakeholderPromptAuthoringInvalidResponseError

const STAKEHOLDER_PROMPT_AUTHORING_EXPECTED_ERROR_NAMES: ReadonlySet<string> = new Set<string>(
  Object.values(STAKEHOLDER_PROMPT_AUTHORING_ERROR_NAME),
)

export function isStakeholderPromptAuthoringExpectedError(error: Error): error is StakeholderPromptAuthoringExpectedError {
  return STAKEHOLDER_PROMPT_AUTHORING_EXPECTED_ERROR_NAMES.has(error.name)
}

export function mapStakeholderPromptAuthoringErrorToHttp(
  error: StakeholderPromptAuthoringExpectedError,
): DomainHttpError<StakeholderPromptAuthoringHttpErrorResponse> {
  return error.match<
    StakeholderPromptAuthoringExpectedError,
    DomainHttpError<StakeholderPromptAuthoringHttpErrorResponse>
  >({
    StakeholderPromptAuthoringProviderUnavailableError: () => ({
      statusCode: StatusCodes.SERVICE_UNAVAILABLE,
      code: STAKEHOLDER_PROMPT_AUTHORING_HTTP_ERROR_CODE.PROVIDER_UNAVAILABLE,
      message: 'A geração com IA não está configurada.',
      details: {},
    }),
    StakeholderPromptAuthoringGenerationFailedError: () => ({
      statusCode: StatusCodes.BAD_GATEWAY,
      code: STAKEHOLDER_PROMPT_AUTHORING_HTTP_ERROR_CODE.GENERATION_FAILED,
      message: 'A IA não conseguiu gerar o stakeholder agora.',
      details: {},
    }),
    StakeholderPromptAuthoringInvalidResponseError: () => ({
      statusCode: StatusCodes.BAD_GATEWAY,
      code: STAKEHOLDER_PROMPT_AUTHORING_HTTP_ERROR_CODE.INVALID_RESPONSE,
      message: 'A IA retornou um rascunho inválido.',
      details: {},
    }),
  })
}
