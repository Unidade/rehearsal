import FastifyRateLimit from '@fastify/rate-limit'
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import activityResponseRoutes from '../../modules/activity-responses/activity-response.routes.js'
import conversationRoutes from '../../modules/conversations/conversation.routes.js'
import liveAgentRoutes, { liveAgentWorkerRoutes } from '../../modules/live-agent/live-agent.routes.js'
import rehearsalAssetRoutes from '../../modules/rehearsal-assets/rehearsal-asset.routes.js'
import rehearsalReviewRoutes from '../../modules/rehearsals/rehearsal-review.routes.js'
import rehearsalRoutes from '../../modules/rehearsals/rehearsal.routes.js'
import roomRoutes from '../../modules/rooms/room.routes.js'
import scenarioRoutes from '../../modules/scenarios/scenario.routes.js'
import stakeholderPromptRoutes from '../../modules/stakeholder-prompts/stakeholder-prompt.routes.js'
import studentRoutes from '../../modules/students/student.routes.js'
import userRoutes from '../../modules/users/user.routes.js'
import { getHealthStatus } from '../../shared/http/health.js'
import {
  buildHttpRateLimitPluginOptions,
  HTTP_RATE_LIMIT_EXEMPT_ROUTE_CONFIG,
} from '../../transport/http-rate-limit.js'

/** One registration per domain module; each module owns its own endpoints. */
const apiRoutes: FastifyPluginAsyncZod = async (fastify) => {
  // Registered inside this route plugin, so only `/api` routes are counted:
  // the SPA, its chunks, Rehearsal media and Better Auth's own routes never
  // are. Its hook is route-level, so it runs after the authentication hook
  // and can count a signed-in user by identity.
  await fastify.register(FastifyRateLimit, buildHttpRateLimitPluginOptions(fastify))

  fastify.get('/health', { config: HTTP_RATE_LIMIT_EXEMPT_ROUTE_CONFIG }, async (request, reply) => {
    const health = await getHealthStatus(fastify)
    return reply.code(health.statusCode).send(health.payload)
  })

  await fastify.register(roomRoutes)
  await fastify.register(scenarioRoutes)
  await fastify.register(stakeholderPromptRoutes)
  await fastify.register(rehearsalRoutes)
  await fastify.register(rehearsalReviewRoutes)
  await fastify.register(conversationRoutes)
  await fastify.register(liveAgentRoutes)
  // Mounted under its own prefix: this is the only route group the browser
  // session cookie does not guard, and it is guarded by the Live Agent Session
  // Token instead. The prefix is what the authentication hook exempts.
  await fastify.register(liveAgentWorkerRoutes, { prefix: '/live-agent' })
  await fastify.register(activityResponseRoutes)
  await fastify.register(rehearsalAssetRoutes)
  await fastify.register(studentRoutes)
  await fastify.register(userRoutes)
}

export default apiRoutes
