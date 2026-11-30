import {
  StakeholderPromptAuthoringHttpErrorResponseSchema,
  StakeholderPromptAuthoringRequestSchema,
  StakeholderPromptAuthoringResultSchema,
} from '@rehearsal/shared/contracts/stakeholder-prompt-authoring'
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { StatusCodes } from 'http-status-codes'
import { requireInstructor } from '../../auth/authorization.js'
import { replyWithDomainResult } from '../../transport/domain-error.http.js'
import { describeHttpErrorResponses } from '../../transport/http-error-response.schemas.js'
import { generateStakeholderPromptAuthoringDraft } from './stakeholder-prompt-authoring.service.js'

const stakeholderPromptRoutes: FastifyPluginAsyncZod = async (fastify) => {
  fastify.post('/instructor/stakeholder-prompt-drafts', {
    schema: {
      body: StakeholderPromptAuthoringRequestSchema,
      response: {
        [StatusCodes.OK]: StakeholderPromptAuthoringResultSchema,
        ...describeHttpErrorResponses(StakeholderPromptAuthoringHttpErrorResponseSchema),
      },
    },
  }, async (request, reply) => {
    requireInstructor(request)
    return replyWithDomainResult(reply, await generateStakeholderPromptAuthoringDraft(fastify, request.body))
  })
}

export default stakeholderPromptRoutes
