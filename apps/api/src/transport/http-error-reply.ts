import type { HttpErrorMessageResponse, HttpErrorResponse } from '@rehearsal/shared/contracts/http-error'
import type { FastifyReply } from 'fastify'
import { StatusCodes } from 'http-status-codes'

export const HTTP_INTERNAL_SERVER_ERROR_RESPONSE = { message: 'Internal server error' } satisfies HttpErrorMessageResponse

/**
 * The only way an error body reaches the wire. Serializing through the route's
 * response schema before `send` catches an undeclared code or detail here,
 * instead of advancing Fastify's error-handler chain with a half-sent reply.
 */
export function sendValidatedHttpErrorResponse(
  reply: FastifyReply,
  httpStatusCode: number,
  httpErrorResponse: HttpErrorResponse,
) {
  reply.code(httpStatusCode).type('application/json')
  try {
    return reply.send(reply.serialize(httpErrorResponse))
  } catch (error) {
    reply.request.log.error({ err: error }, 'could not serialize HTTP error response')
    // This fixed contract body also works when the route's error schema is broken.
    return reply.code(StatusCodes.INTERNAL_SERVER_ERROR).send(JSON.stringify(HTTP_INTERNAL_SERVER_ERROR_RESPONSE))
  }
}
