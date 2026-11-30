import type { HttpErrorMessageResponse } from '@rehearsal/shared/contracts/http-error'
import { StatusCodes } from 'http-status-codes'
import type { DomainHttpError } from '../../transport/domain-error.http.js'
import { ACTIVITY_ERROR_NAME, type ActivityAnswerInvalidError } from './activity-registry.js'

export type ActivityExpectedError = ActivityAnswerInvalidError

const ACTIVITY_EXPECTED_ERROR_NAMES: ReadonlySet<string> = new Set<string>(Object.values(ACTIVITY_ERROR_NAME))

export function isActivityExpectedError(error: Error): error is ActivityExpectedError {
  return ACTIVITY_EXPECTED_ERROR_NAMES.has(error.name)
}

export function mapActivityErrorToHttp(error: ActivityExpectedError): DomainHttpError<HttpErrorMessageResponse> {
  return error.match<ActivityExpectedError, DomainHttpError<HttpErrorMessageResponse>>({
    ActivityAnswerInvalidError: (matchedError) => ({ statusCode: StatusCodes.BAD_REQUEST, message: matchedError.message }),
  })
}
