import { fromNodeHeaders } from 'better-auth/node'
import { USER_ROLE } from '@rehearsal/shared'
import {
  RehearsalClockSchema,
  RehearsalEntryCommandSchema,
  RehearsalEntrySchema,
  RehearsalFinalizationCommandSchema,
  RehearsalFinalizationResultSchema,
  RehearsalLifecycleHttpErrorResponseSchema,
  RehearsalLiveEventQuerySchema,
  RehearsalPathParametersSchema,
  RehearsalStartCommandSchema,
} from '@rehearsal/shared/contracts/rehearsal'
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { StatusCodes } from 'http-status-codes'
import { replyWithDomainResult } from '../../transport/domain-error.http.js'
import { describeHttpErrorResponses } from '../../transport/http-error-response.schemas.js'
import { HTTP_RATE_LIMIT_EXEMPT_ROUTE_CONFIG } from '../../transport/http-rate-limit.js'
import { httpError } from '../../shared/http/http-error.js'
import { presentRehearsalEntry } from './rehearsal-entry.presenter.js'
import { enterRoom } from './rehearsal-entry.service.js'
import {
  listRehearsalLiveInvalidations,
  parseRehearsalLiveEventCursor,
} from './rehearsal-live-events.js'
import {
  finalizeRehearsal,
  getRehearsalClock,
  startRehearsalConversation,
} from './rehearsal.service.js'

const rehearsalLifecycleHttpErrorResponses = describeHttpErrorResponses(RehearsalLifecycleHttpErrorResponseSchema)

const rehearsalRoutes: FastifyPluginAsyncZod = async (fastify) => {
  fastify.post('/rehearsals/entry', {
    schema: {
      body: RehearsalEntryCommandSchema,
      response: { [StatusCodes.OK]: RehearsalEntrySchema, ...rehearsalLifecycleHttpErrorResponses },
    },
  }, async (request, reply) => {
    if (request.actor.role !== USER_ROLE.STUDENT) httpError(StatusCodes.FORBIDDEN, 'student role required')
    const entryResult = await enterRoom(fastify, request.actor.userId, request.body.key)
    if (entryResult.isErr()) return replyWithDomainResult(reply, entryResult)
    return presentRehearsalEntry(entryResult.value)
  })

  fastify.get('/rehearsals/:rehearsalId/clock', {
    schema: {
      params: RehearsalPathParametersSchema,
      response: { [StatusCodes.OK]: RehearsalClockSchema, ...rehearsalLifecycleHttpErrorResponses },
    },
  }, async (request, reply) => {
    if (request.actor.role !== USER_ROLE.STUDENT) httpError(StatusCodes.FORBIDDEN, 'student role required')
    return replyWithDomainResult(reply, await getRehearsalClock(fastify, request.params.rehearsalId, request.actor.userId))
  })

  // Exempt from request quotas: a refused `EventSource` never reconnects, and
  // the stream itself revalidates the session while it stays open.
  fastify.get('/rehearsals/:rehearsalId/events', {
    config: HTTP_RATE_LIMIT_EXEMPT_ROUTE_CONFIG,
    schema: { params: RehearsalPathParametersSchema, querystring: RehearsalLiveEventQuerySchema },
  }, async (request, reply) => {
    if (request.actor.role !== USER_ROLE.STUDENT) httpError(StatusCodes.FORBIDDEN, 'student role required')
    const rehearsalLastEventId = request.headers['last-event-id']
    const rehearsalLiveEventCursor = parseRehearsalLiveEventCursor(
      (Array.isArray(rehearsalLastEventId) ? rehearsalLastEventId[0] : rehearsalLastEventId)
        ?? request.query.cursor,
    )
    // An expected failure is answered before the stream's headers are sent;
    // once hijacked, the stream can only end.
    const initialInvalidationResult = await listRehearsalLiveInvalidations(
      fastify, request.params.rehearsalId, request.actor.userId, rehearsalLiveEventCursor,
    )
    if (initialInvalidationResult.isErr()) return replyWithDomainResult(reply, initialInvalidationResult)

    reply.hijack()
    reply.raw.writeHead(StatusCodes.OK, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    })
    const { rehearsalId } = request.params
    const { userId } = request.actor
    fastify.rehearsalLiveStreams.open({
      connection: reply.raw,
      cursor: rehearsalLiveEventCursor,
      initialInvalidation: initialInvalidationResult.value,
      readInvalidations: (cursor) => listRehearsalLiveInvalidations(fastify, rehearsalId, userId, cursor),
      // Logout, expiry, or revocation of the browser session ends the stream;
      // the reconnect is then refused by authentication.
      isSessionCurrent: async () => {
        const session = await fastify.auth.api.getSession({
          headers: fromNodeHeaders(request.headers),
          query: { disableRefresh: true },
        })
        return session?.user.id === userId
      },
      logger: request.log,
    })
  })

  // The Student's explicit Start. Onboarding before it consumes no conversation
  // time; repeating it from the same client returns the established clock.
  fastify.post('/rehearsals/:rehearsalId/start', {
    schema: {
      params: RehearsalPathParametersSchema,
      body: RehearsalStartCommandSchema,
      response: { [StatusCodes.CREATED]: RehearsalClockSchema, ...rehearsalLifecycleHttpErrorResponses },
    },
  }, async (request, reply) => {
    if (request.actor.role !== USER_ROLE.STUDENT) httpError(StatusCodes.FORBIDDEN, 'student role required')
    return replyWithDomainResult(
      reply.code(StatusCodes.CREATED),
      await startRehearsalConversation(fastify, request.params.rehearsalId, request.actor.userId, {
        initialInteractionMode: request.body.initialInteractionMode,
        expectedLifecycleVersion: request.body.expectedLifecycleVersion,
      }),
    )
  })

  fastify.post('/rehearsals/:rehearsalId/finalization', {
    schema: {
      params: RehearsalPathParametersSchema,
      body: RehearsalFinalizationCommandSchema,
      response: { [StatusCodes.OK]: RehearsalFinalizationResultSchema, ...rehearsalLifecycleHttpErrorResponses },
    },
  }, async (request, reply) => {
    if (request.actor.role !== USER_ROLE.STUDENT) httpError(StatusCodes.FORBIDDEN, 'student role required')
    return replyWithDomainResult(reply, await finalizeRehearsal(fastify, request.params.rehearsalId, request.actor.userId, {
      confirmConversationEnd: request.body.confirmConversationEnd,
      answers: request.body.answers,
    }))
  })
}

export default rehearsalRoutes
