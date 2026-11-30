import {
  ACTIVITY_RESPONSE_HTTP_ERROR_CODE,
  type ActivityResponseHttpErrorResponse,
} from '@rehearsal/shared/contracts/activity-response'
import type { HttpErrorMessageResponse } from '@rehearsal/shared/contracts/http-error'
import { StatusCodes } from 'http-status-codes'
import type { DomainHttpError } from '../../transport/domain-error.http.js'
import {
  ACTIVITY_RESPONSE_REVIEW_ERROR_NAME,
  type ActivityResponseGradedAutomaticallyError,
  type ActivityResponseNotFoundInRoomError,
} from './activity-response-review.service.js'
import {
  ACTIVITY_RESPONSE_ERROR_NAME,
  type ActivityResponseRoomActivityNotFoundError,
  type ActivityResponseRevisionConflictError,
} from './activity-response.repository.js'

export type ActivityResponseExpectedError =
  | ActivityResponseGradedAutomaticallyError
  | ActivityResponseNotFoundInRoomError
  | ActivityResponseRoomActivityNotFoundError
  | ActivityResponseRevisionConflictError

const ACTIVITY_RESPONSE_EXPECTED_ERROR_NAMES: ReadonlySet<string> =
  new Set<string>([
    ...Object.values(ACTIVITY_RESPONSE_ERROR_NAME),
    ...Object.values(ACTIVITY_RESPONSE_REVIEW_ERROR_NAME),
  ])

export function isActivityResponseExpectedError(
  error: Error,
): error is ActivityResponseExpectedError {
  return ACTIVITY_RESPONSE_EXPECTED_ERROR_NAMES.has(error.name)
}

type ActivityResponseHttpError = DomainHttpError<
  ActivityResponseHttpErrorResponse | HttpErrorMessageResponse
>

export function mapActivityResponseErrorToHttp(
  error: ActivityResponseExpectedError,
): ActivityResponseHttpError {
  return error.match<ActivityResponseExpectedError, ActivityResponseHttpError>({
    ActivityResponseRevisionConflictError: (matchedError) => ({
      statusCode: StatusCodes.CONFLICT,
      code: ACTIVITY_RESPONSE_HTTP_ERROR_CODE.REVISION_CONFLICT,
      message: 'the Activity Response changed; refresh before saving',
      details: {
        activityId: matchedError.activityId,
        expectedRevision: matchedError.expectedRevision,
        currentRevision: matchedError.currentRevision,
      },
    }),
    ActivityResponseNotFoundInRoomError: () => ({
      statusCode: StatusCodes.NOT_FOUND,
      message: 'activityResponse not found in room',
    }),
    ActivityResponseGradedAutomaticallyError: () => ({
      statusCode: StatusCodes.CONFLICT,
      message: 'single choice activityResponses are graded automatically',
    }),
    ActivityResponseRoomActivityNotFoundError: (matchedError) => ({
      statusCode: StatusCodes.UNPROCESSABLE_ENTITY,
      code: ACTIVITY_RESPONSE_HTTP_ERROR_CODE.ACTIVITY_RESPONSE_ROOM_ACTIVITY_NOT_FOUND,
      message: 'this Activity does not belong to the Room',
      details: { activityId: matchedError.activityId },
    }),
  })
}
