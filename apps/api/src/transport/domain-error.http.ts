import type { HttpErrorMessageResponse, HttpErrorResponse } from '@rehearsal/shared/contracts/http-error'
import type { InferOk, Result } from 'better-result'
import type { FastifyReply } from 'fastify'
import type { StatusCodes } from 'http-status-codes'
import { isActivityExpectedError, mapActivityErrorToHttp, type ActivityExpectedError } from '../modules/activities/activity.http.js'
import {
  isActivityResponseExpectedError,
  mapActivityResponseErrorToHttp,
  type ActivityResponseExpectedError,
} from '../modules/activity-responses/activity-response.http.js'
import {
  isStakeholderConversationExpectedError,
  mapStakeholderConversationErrorToHttp,
  type StakeholderConversationExpectedError,
} from '../modules/conversations/conversation.http.js'
import {
  isLiveAgentExpectedError,
  mapLiveAgentErrorToHttp,
  type LiveAgentExpectedError,
} from '../modules/live-agent/live-agent-error.http.js'
import {
  isRehearsalAssetExpectedError,
  mapRehearsalAssetErrorToHttp,
  type RehearsalAssetExpectedError,
} from '../modules/rehearsal-assets/rehearsal-asset.http.js'
import {
  isRehearsalExpectedError,
  mapRehearsalErrorToHttp,
  type RehearsalExpectedError,
} from '../modules/rehearsals/rehearsal.http.js'
import {
  isRehearsalRoomExpectedError,
  mapRehearsalRoomErrorToHttp,
  type RehearsalRoomExpectedError,
} from '../modules/rooms/room.http.js'
import {
  isScenarioExpectedError,
  mapScenarioErrorToHttp,
  type ScenarioExpectedError,
} from '../modules/scenarios/scenario.http.js'
import {
  isStakeholderPromptAuthoringExpectedError,
  mapStakeholderPromptAuthoringErrorToHttp,
  type StakeholderPromptAuthoringExpectedError,
} from '../modules/stakeholder-prompts/stakeholder-prompt-authoring.http.js'
import { isUserExpectedError, mapUserErrorToHttp, type UserExpectedError } from '../modules/users/user.http.js'
import { sendValidatedHttpErrorResponse } from './http-error-reply.js'

/**
 * The transport shape a domain module produces for one of its own expected
 * failures: the response body its contract declares, plus the status code.
 * Coded bodies are typed with the domain's contract, so a mapping that drifts
 * from the declared details is a compile error; a failure the browser only
 * displays carries a message alone.
 */
export type DomainHttpError<
  DomainHttpErrorResponse extends Required<HttpErrorResponse> | HttpErrorMessageResponse =
    Required<HttpErrorResponse> | HttpErrorMessageResponse,
> = DomainHttpErrorResponse & { statusCode: StatusCodes }

/** Every expected failure a domain command may return. */
export type DomainExpectedError =
  | ActivityExpectedError
  | ActivityResponseExpectedError
  | LiveAgentExpectedError
  | RehearsalAssetExpectedError
  | RehearsalExpectedError
  | RehearsalRoomExpectedError
  | ScenarioExpectedError
  | StakeholderConversationExpectedError
  | StakeholderPromptAuthoringExpectedError
  | UserExpectedError

/**
 * The transport seam. Every domain module decides what each of its failures
 * means over HTTP, exhaustively; this only selects the owning module, so a
 * route never branches on a domain state itself.
 */
export function mapDomainErrorToHttp(error: DomainExpectedError): DomainHttpError {
  if (isActivityExpectedError(error)) return mapActivityErrorToHttp(error)
  if (isActivityResponseExpectedError(error)) return mapActivityResponseErrorToHttp(error)
  if (isLiveAgentExpectedError(error)) return mapLiveAgentErrorToHttp(error)
  if (isRehearsalAssetExpectedError(error)) return mapRehearsalAssetErrorToHttp(error)
  if (isRehearsalExpectedError(error)) return mapRehearsalErrorToHttp(error)
  if (isRehearsalRoomExpectedError(error)) return mapRehearsalRoomErrorToHttp(error)
  if (isScenarioExpectedError(error)) return mapScenarioErrorToHttp(error)
  if (isStakeholderConversationExpectedError(error)) return mapStakeholderConversationErrorToHttp(error)
  if (isStakeholderPromptAuthoringExpectedError(error)) return mapStakeholderPromptAuthoringErrorToHttp(error)
  if (isUserExpectedError(error)) return mapUserErrorToHttp(error)
  return assertDomainErrorIsMapped(error)
}

function assertDomainErrorIsMapped(error: never): never {
  throw new Error(`expected domain error ${(error as Error).name} has no HTTP mapping`)
}

/**
 * The one way a route answers a domain command: the success value goes
 * through the route's success schema, and an expected failure is mapped and
 * sent through its error schema. The reply's status — 201 for a creation, say —
 * applies only to the success.
 */
export function replyWithDomainResult<DomainResult extends Result<unknown, DomainExpectedError>>(
  reply: FastifyReply,
  result: DomainResult,
): InferOk<DomainResult> | FastifyReply {
  if (result.isOk()) return result.value as InferOk<DomainResult>
  const { statusCode, ...domainHttpErrorResponse } = mapDomainErrorToHttp(result.error as DomainExpectedError)
  return sendValidatedHttpErrorResponse(reply, statusCode, domainHttpErrorResponse)
}
