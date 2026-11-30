import { RehearsalAssetCatalogSchema } from '@rehearsal/shared/contracts/rehearsal-asset'
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { StatusCodes } from 'http-status-codes'
import { requireInstructor } from '../../auth/authorization.js'
import { describeHttpErrorResponses } from '../../transport/http-error-response.schemas.js'
import { getRehearsalAssetCatalog } from './rehearsal-asset.service.js'

const rehearsalAssetRoutes: FastifyPluginAsyncZod = async (fastify) => {
  fastify.get(
    '/instructor/rehearsal-assets',
    {
      schema: {
        response: {
          [StatusCodes.OK]: RehearsalAssetCatalogSchema,
          ...describeHttpErrorResponses(),
        },
      },
    },
    async (request) => {
      requireInstructor(request)
      return getRehearsalAssetCatalog(fastify)
    },
  )
}

export default rehearsalAssetRoutes
