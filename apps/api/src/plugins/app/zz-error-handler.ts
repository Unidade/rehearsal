import fp from 'fastify-plugin'
import type { FastifyPluginAsync } from 'fastify'
import { hasZodFastifySchemaValidationErrors } from 'fastify-type-provider-zod'
import { HttpError } from '../../shared/http/http-error.js'
import { StatusCodes } from 'http-status-codes'
import { HTTP_INTERNAL_SERVER_ERROR_RESPONSE, sendValidatedHttpErrorResponse } from '../../transport/http-error-reply.js'
import { z } from 'zod'

const FastifyClientErrorSchema = z.object({
  statusCode: z.number().int().min(400).max(499),
  message: z.string(),
})

/**
 * Expected domain failures never reach this handler: routes answer them from
 * the command's Result. What remains is guards, invalid requests, and faults.
 * The filename keeps the application error handler last within its autoload group.
 */
const errorHandlerPlugin: FastifyPluginAsync = async (app) => {
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof HttpError) return sendValidatedHttpErrorResponse(reply, error.statusCode, { message: error.message })

    if ((error as NodeJS.ErrnoException).code === 'ECONNREFUSED') {
      request.log.error({ err: error }, 'request failed')
      return sendValidatedHttpErrorResponse(reply, StatusCodes.SERVICE_UNAVAILABLE, { message: 'Database is unavailable' })
    }

    if (hasZodFastifySchemaValidationErrors(error)) {
      const first = error.validation[0]
      const msg = first?.message ?? 'Request validation failed'
      request.log.warn({ invalidFields: error.validation.length }, 'request validation failed')
      return sendValidatedHttpErrorResponse(reply, StatusCodes.BAD_REQUEST, { message: msg })
    }

    // Fastify's own transport failures — an empty JSON body, an unsupported
    // content type — already carry the status the client should see. Without
    // this they would be reported as 500 and read as a server fault.
    const fastifyClientError = FastifyClientErrorSchema.safeParse(error)
    if (fastifyClientError.success) {
      request.log.warn({ err: error }, 'request rejected')
      return sendValidatedHttpErrorResponse(reply, fastifyClientError.data.statusCode, { message: fastifyClientError.data.message })
    }

    request.log.error({ err: error }, 'request failed')
    return sendValidatedHttpErrorResponse(reply, StatusCodes.INTERNAL_SERVER_ERROR, HTTP_INTERNAL_SERVER_ERROR_RESPONSE)
  })
}

export default fp(errorHandlerPlugin, {
  name: 'error-handler'
})
