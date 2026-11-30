import {
  RehearsalReviewCommandSchema,
  RehearsalReviewPathParametersSchema,
  RehearsalReviewResultSchema,
  RoomEvidencePathParametersSchema,
  RoomEvidenceSchema,
} from '@rehearsal/shared/contracts/review'
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { StatusCodes } from 'http-status-codes'
import { requireRoomOwner } from '../../auth/authorization.js'
import { replyWithDomainResult } from '../../transport/domain-error.http.js'
import { describeHttpErrorResponses } from '../../transport/http-error-response.schemas.js'
import {
  listRoomRehearsalEvidence,
  recordRehearsalReview,
} from './rehearsal-review.service.js'

/** The Instructor's read and write side of a finished Rehearsal. */
const rehearsalReviewRoutes: FastifyPluginAsyncZod = async (fastify) => {
  fastify.get(
    '/instructor/rooms/:roomId/evidence',
    {
      schema: {
        params: RoomEvidencePathParametersSchema,
        response: {
          [StatusCodes.OK]: RoomEvidenceSchema,
          ...describeHttpErrorResponses(),
        },
      },
    },
    async (request) => {
      await requireRoomOwner(fastify, request, request.params.roomId)
      return listRoomRehearsalEvidence(fastify, request.params.roomId)
    },
  )

  fastify.put(
    '/instructor/rooms/:roomId/rehearsals/:rehearsalId/review',
    {
      schema: {
        params: RehearsalReviewPathParametersSchema,
        body: RehearsalReviewCommandSchema,
        response: {
          [StatusCodes.OK]: RehearsalReviewResultSchema,
          ...describeHttpErrorResponses(),
        },
      },
    },
    async (request, reply) => {
      await requireRoomOwner(fastify, request, request.params.roomId)
      return replyWithDomainResult(
        reply,
        await recordRehearsalReview(
          fastify,
          request.params.roomId,
          request.params.rehearsalId,
          request.body,
          request.actor.userId,
        ),
      )
    },
  )
}

export default rehearsalReviewRoutes
