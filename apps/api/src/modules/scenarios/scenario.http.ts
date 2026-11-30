import type { HttpErrorMessageResponse } from '@rehearsal/shared/contracts/http-error'
import { StatusCodes } from 'http-status-codes'
import type { DomainHttpError } from '../../transport/domain-error.http.js'
import {
  SCENARIO_ERROR_NAME,
  type ScenarioDraftNotFoundError,
  type ScenarioActivityIdentityInvalidError,
} from './scenario.service.js'

export type ScenarioExpectedError =
  | ScenarioDraftNotFoundError
  | ScenarioActivityIdentityInvalidError

const SCENARIO_EXPECTED_ERROR_NAMES: ReadonlySet<string> = new Set<string>(
  Object.values(SCENARIO_ERROR_NAME),
)

export function isScenarioExpectedError(
  error: Error,
): error is ScenarioExpectedError {
  return SCENARIO_EXPECTED_ERROR_NAMES.has(error.name)
}

export function mapScenarioErrorToHttp(
  error: ScenarioExpectedError,
): DomainHttpError<HttpErrorMessageResponse> {
  return error.match<
    ScenarioExpectedError,
    DomainHttpError<HttpErrorMessageResponse>
  >({
    ScenarioDraftNotFoundError: () => ({
      statusCode: StatusCodes.NOT_FOUND,
      message: 'scenario draft not found',
    }),
    ScenarioActivityIdentityInvalidError: () => ({
      statusCode: StatusCodes.UNPROCESSABLE_ENTITY,
      message: 'the Activity identity belongs to another Room',
    }),
  })
}
