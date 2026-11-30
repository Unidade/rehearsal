import { USER_ROLE } from '@rehearsal/shared'
import {
  ActivityResponseHttpErrorResponseSchema,
  ActivityResponseListSchema,
  ActivityResponseReviewCommandSchema,
  ActivityResponseReviewPathParametersSchema,
  ActivityResponseSaveCommandSchema,
  ActivityResponseSchema,
} from '@rehearsal/shared/contracts/activity-response'
import {
  RehearsalLifecycleHttpErrorResponseSchema,
  RehearsalPathParametersSchema,
} from '@rehearsal/shared/contracts/rehearsal'
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { StatusCodes } from 'http-status-codes'
import { requireRoomOwner } from '../../auth/authorization.js'
import { replyWithDomainResult } from '../../transport/domain-error.http.js'
import { describeHttpErrorResponses } from '../../transport/http-error-response.schemas.js'
import { httpError } from '../../shared/http/http-error.js'
import {
  listActivityResponses,
  saveRehearsalActivityResponse,
} from '../rehearsals/rehearsal.service.js'
import { recordActivityResponseInstructorReview } from './activity-response-review.service.js'

const activityResponseRoutes: FastifyPluginAsyncZod = async (fastify) => {
  fastify.get(
    '/rehearsals/:rehearsalId/activity-responses',
    {
      schema: {
        params: RehearsalPathParametersSchema,
        response: {
          [StatusCodes.OK]: ActivityResponseListSchema,
          ...describeHttpErrorResponses(
            RehearsalLifecycleHttpErrorResponseSchema,
          ),
        },
      },
    },
    async (request, reply) => {
      if (request.actor.role !== USER_ROLE.STUDENT)
        httpError(StatusCodes.FORBIDDEN, 'student role required')
      return replyWithDomainResult(
        reply,
        await listActivityResponses(
          fastify,
          request.params.rehearsalId,
          request.actor.userId,
        ),
      )
    },
  )

  fastify.post(
    '/rehearsals/:rehearsalId/activity-responses',
    {
      schema: {
        params: RehearsalPathParametersSchema,
        body: ActivityResponseSaveCommandSchema,
        response: {
          [StatusCodes.CREATED]: ActivityResponseSchema,
          ...describeHttpErrorResponses(
            RehearsalLifecycleHttpErrorResponseSchema,
            ActivityResponseHttpErrorResponseSchema,
          ),
        },
      },
    },
    async (request, reply) => {
      if (request.actor.role !== USER_ROLE.STUDENT)
        httpError(StatusCodes.FORBIDDEN, 'student role required')
      return replyWithDomainResult(
        reply.code(StatusCodes.CREATED),
        await saveRehearsalActivityResponse(
          fastify,
          request.params.rehearsalId,
          request.actor.userId,
          {
            activityId: request.body.activityId,
            answer: request.body.answer,
            expectedRevision: request.body.expectedRevision,
          },
        ),
      )
    },
  )

  fastify.put(
    '/instructor/rooms/:roomId/activity-responses/:activityResponseId/review',
    {
      schema: {
        params: ActivityResponseReviewPathParametersSchema,
        body: ActivityResponseReviewCommandSchema,
        response: {
          [StatusCodes.OK]: ActivityResponseSchema,
          ...describeHttpErrorResponses(
            ActivityResponseHttpErrorResponseSchema,
          ),
        },
      },
    },
    async (request, reply) => {
      await requireRoomOwner(fastify, request, request.params.roomId)
      return replyWithDomainResult(
        reply,
        await recordActivityResponseInstructorReview(
          fastify,
          request.params.roomId,
          request.params.activityResponseId,
          request.body,
          request.actor.userId,
        ),
      )
    },
  )
}

export default activityResponseRoutes
