import { USER_ROLE } from '@rehearsal/shared'
import {
  TypedStakeholderTurnCommandSchema,
  TypedStakeholderTurnResultSchema,
  RehearsalMessageHttpErrorResponseSchema,
} from '@rehearsal/shared/contracts/conversation'
import {
  RehearsalLifecycleHttpErrorResponseSchema,
  RehearsalPathParametersSchema,
} from '@rehearsal/shared/contracts/rehearsal'
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { StatusCodes } from 'http-status-codes'
import { replyWithDomainResult } from '../../transport/domain-error.http.js'
import { describeHttpErrorResponses } from '../../transport/http-error-response.schemas.js'
import { describeHttpRateLimitRouteConfig, HTTP_RATE_LIMIT_POLICY } from '../../transport/http-rate-limit.js'
import { httpError } from '../../shared/http/http-error.js'
import { replyToStudent } from './stakeholder-reply.service.js'

/**
 * The Student's typed conversation with the simulated Stakeholder.
 *
 * Spoken turns do not come through here: they run inside the LiveKit Agent,
 * which persists both sides through `/api/live-agent/session/messages`. This is
 * the typed fallback for a Rehearsal with no live voice session open.
 */
const conversationRoutes: FastifyPluginAsyncZod = async (fastify) => {
  fastify.post(
    '/rehearsals/:rehearsalId/messages',
    {
      config: describeHttpRateLimitRouteConfig(fastify, HTTP_RATE_LIMIT_POLICY.TYPED_STAKEHOLDER_TURN),
      schema: {
        params: RehearsalPathParametersSchema,
        body: TypedStakeholderTurnCommandSchema,
        response: {
          [StatusCodes.OK]: TypedStakeholderTurnResultSchema,
          ...describeHttpErrorResponses(
            RehearsalLifecycleHttpErrorResponseSchema,
            RehearsalMessageHttpErrorResponseSchema,
          ),
        },
      },
    },
    async (request, reply) => {
      if (request.actor.role !== USER_ROLE.STUDENT)
        httpError(StatusCodes.FORBIDDEN, 'student role required')
      return replyWithDomainResult(
        reply,
        await replyToStudent(
          fastify,
          request.params.rehearsalId,
          request.actor.userId,
          request.body.message,
          request.body.clientMessageId,
        ),
      )
    },
  )
}

export default conversationRoutes
