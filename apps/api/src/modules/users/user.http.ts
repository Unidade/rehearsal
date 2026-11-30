import type { HttpErrorMessageResponse } from '@rehearsal/shared/contracts/http-error'
import { StatusCodes } from 'http-status-codes'
import type { DomainHttpError } from '../../transport/domain-error.http.js'
import { USER_ERROR_NAME, type UserEmailAlreadyRegisteredError } from './user.service.js'

export type UserExpectedError = UserEmailAlreadyRegisteredError

const USER_EXPECTED_ERROR_NAMES: ReadonlySet<string> = new Set<string>(Object.values(USER_ERROR_NAME))

export function isUserExpectedError(error: Error): error is UserExpectedError {
  return USER_EXPECTED_ERROR_NAMES.has(error.name)
}

export function mapUserErrorToHttp(error: UserExpectedError): DomainHttpError<HttpErrorMessageResponse> {
  return error.match<UserExpectedError, DomainHttpError<HttpErrorMessageResponse>>({
    UserEmailAlreadyRegisteredError: () => ({ statusCode: StatusCodes.CONFLICT, message: 'email is already registered' }),
  })
}
