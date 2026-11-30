import type { HttpErrorMessageResponse } from '@rehearsal/shared/contracts/http-error'
import { StatusCodes } from 'http-status-codes'
import type { DomainHttpError } from '../../transport/domain-error.http.js'
import {
  REHEARSAL_ASSET_ERROR_NAME,
  type RehearsalAvatarAssetUnknownError,
  type RehearsalBackgroundAssetUnknownError,
} from './rehearsal-asset.service.js'

export type RehearsalAssetExpectedError = RehearsalAvatarAssetUnknownError | RehearsalBackgroundAssetUnknownError

const REHEARSAL_ASSET_EXPECTED_ERROR_NAMES: ReadonlySet<string> = new Set<string>(Object.values(REHEARSAL_ASSET_ERROR_NAME))

export function isRehearsalAssetExpectedError(error: Error): error is RehearsalAssetExpectedError {
  return REHEARSAL_ASSET_EXPECTED_ERROR_NAMES.has(error.name)
}

export function mapRehearsalAssetErrorToHttp(error: RehearsalAssetExpectedError): DomainHttpError<HttpErrorMessageResponse> {
  return error.match<RehearsalAssetExpectedError, DomainHttpError<HttpErrorMessageResponse>>({
    RehearsalAvatarAssetUnknownError: () => ({ statusCode: StatusCodes.BAD_REQUEST, message: 'unknown rehearsal avatar' }),
    RehearsalBackgroundAssetUnknownError: () => ({ statusCode: StatusCodes.BAD_REQUEST, message: 'unknown rehearsal background' }),
  })
}
