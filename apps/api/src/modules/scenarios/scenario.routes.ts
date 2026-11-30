import {
  ScenarioDraftSchema,
  ScenarioResultSchema,
  ScenarioRoomPathParametersSchema,
} from '@rehearsal/shared/contracts/scenario'
import { RoomLifecycleHttpErrorResponseSchema } from '@rehearsal/shared/contracts/room'
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { StatusCodes } from 'http-status-codes'
import { requireInstructor, requireRoomOwner } from '../../auth/authorization.js'
import { replyWithDomainResult } from '../../transport/domain-error.http.js'
import { describeHttpErrorResponses } from '../../transport/http-error-response.schemas.js'
import { createScenario, getScenarioDraft, updateScenarioDraft } from './scenario.service.js'

/** Authoring a Room's Scenario: its Stakeholder, its Activities, its schedule. */
const scenarioRoutes: FastifyPluginAsyncZod = async (fastify) => {
  fastify.post('/instructor/scenarios', {
    schema: {
      body: ScenarioDraftSchema,
      response: { [StatusCodes.CREATED]: ScenarioResultSchema, ...describeHttpErrorResponses() },
    },
  }, async (request, reply) => {
    const actor = requireInstructor(request)
    return replyWithDomainResult(reply.code(StatusCodes.CREATED), await createScenario(fastify, actor.userId, request.body))
  })

  fastify.get('/instructor/scenarios/:roomId', {
    schema: {
      params: ScenarioRoomPathParametersSchema,
      response: { [StatusCodes.OK]: ScenarioDraftSchema, ...describeHttpErrorResponses() },
    },
  }, async (request, reply) => {
    await requireRoomOwner(fastify, request, request.params.roomId)
    return replyWithDomainResult(reply, await getScenarioDraft(fastify, request.params.roomId))
  })

  fastify.put('/instructor/scenarios/:roomId', {
    schema: {
      params: ScenarioRoomPathParametersSchema,
      body: ScenarioDraftSchema,
      response: {
        [StatusCodes.OK]: ScenarioResultSchema,
        ...describeHttpErrorResponses(RoomLifecycleHttpErrorResponseSchema),
      },
    },
  }, async (request, reply) => {
    const actor = requireInstructor(request)
    await requireRoomOwner(fastify, request, request.params.roomId)
    return replyWithDomainResult(
      reply,
      await updateScenarioDraft(fastify, actor.userId, request.params.roomId, request.body),
    )
  })
}

export default scenarioRoutes
