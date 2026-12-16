import { RehearsalMessageHttpErrorResponseSchema } from '@rehearsal/shared/contracts/conversation'
import { USER_ROLE } from '@rehearsal/shared'
import {
  LiveAgentAttachmentCommandSchema,
  LiveAgentBrowserSessionSchema,
  LiveAgentFailureReportCommandSchema,
  LiveAgentHttpErrorResponseSchema,
  LiveAgentReportResultSchema,
  LiveAgentRuntimeReportCommandSchema,
  LiveAgentSessionContextSchema,
  LiveAgentTranscriptAppendCommandSchema,
  LiveAgentTranscriptAppendResultSchema,
} from '@rehearsal/shared/contracts/live-agent'
import {
  RehearsalLifecycleHttpErrorResponseSchema,
  RehearsalPathParametersSchema,
} from '@rehearsal/shared/contracts/rehearsal'
import {
  SpeechProfilePreviewPathParametersSchema,
  SpeechProfilePreviewRequestSchema,
} from '@rehearsal/shared/contracts/rehearsal-asset'
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { StatusCodes } from 'http-status-codes'
import { requireInstructor } from '../../auth/authorization.js'
import { httpError } from '../../shared/http/http-error.js'
import { replyWithDomainResult } from '../../transport/domain-error.http.js'
import { describeHttpErrorResponses } from '../../transport/http-error-response.schemas.js'
import {
  describeHttpRateLimitRouteConfig,
  HTTP_RATE_LIMIT_EXEMPT_ROUTE_CONFIG,
  HTTP_RATE_LIMIT_POLICY,
} from '../../transport/http-rate-limit.js'
import { LIVE_AGENT_SPEECH_PREVIEW_AUDIO_CONTENT_TYPE } from './fish-speech-preview.gateway.js'
import type { LiveAgentSessionGrant } from './live-agent-session.js'
import {
  appendLiveAgentTranscriptMessage,
  acquireRehearsalLiveAttachment,
  readLiveAgentSessionContext,
  recordLiveAgentFailure,
  recordLiveAgentRuntime,
} from './live-agent-session.service.js'
import { synthesizeSpeechProfilePreview } from './speech-profile-preview.service.js'

declare module 'fastify' {
  interface FastifyRequest {
    liveAgentSessionGrant: LiveAgentSessionGrant | null
  }
}

/** The Student's spoken conversation, run by the LiveKit Agent. */
const liveAgentRoutes: FastifyPluginAsyncZod = async (fastify) => {
  // Acquire a disposable browser attachment to the durable Live Session.
  fastify.post(
    '/rehearsals/:rehearsalId/live-attachment',
    {
      config: describeHttpRateLimitRouteConfig(fastify, HTTP_RATE_LIMIT_POLICY.LIVE_ATTACHMENT),
      schema: {
        params: RehearsalPathParametersSchema,
        body: LiveAgentAttachmentCommandSchema,
        response: {
          [StatusCodes.CREATED]: LiveAgentBrowserSessionSchema,
          ...describeHttpErrorResponses(
            RehearsalLifecycleHttpErrorResponseSchema,
            LiveAgentHttpErrorResponseSchema,
          ),
        },
      },
    },
    async (request, reply) => {
      if (request.actor.role !== USER_ROLE.STUDENT)
        httpError(StatusCodes.FORBIDDEN, 'student role required')
      return replyWithDomainResult(
        reply.code(StatusCodes.CREATED),
        await acquireRehearsalLiveAttachment(
          fastify,
          request.params.rehearsalId,
          request.actor.userId,
          request.body,
          request.log,
        ),
      )
    },
  )

  // An Instructor hears a Speech Profile's voice while authoring a Room. The
  // answer is MP3 audio, so only failures have a JSON schema.
  fastify.post(
    '/instructor/speech-profiles/:speechProfileId/preview',
    {
      config: describeHttpRateLimitRouteConfig(fastify, HTTP_RATE_LIMIT_POLICY.INSTRUCTOR_PROVIDER_REQUEST),
      schema: {
        params: SpeechProfilePreviewPathParametersSchema,
        body: SpeechProfilePreviewRequestSchema,
        response: describeHttpErrorResponses(),
      },
    },
    async (request, reply) => {
      requireInstructor(request)
      const audioResult = await synthesizeSpeechProfilePreview(
        fastify,
        request.params.speechProfileId,
        request.body.text,
      )
      if (audioResult.isErr()) return replyWithDomainResult(reply, audioResult)
      return reply
        .type(LIVE_AGENT_SPEECH_PREVIEW_AUDIO_CONTENT_TYPE)
        .send(Buffer.from(audioResult.value))
    },
  )
}

/**
 * The Agent-facing surface, mounted outside the browser session cookie.
 *
 * The Agent worker authenticates with the Live Agent Session Token its job was
 * dispatched with. The token is the only thing that names a Rehearsal here: no
 * route in this plugin reads a Rehearsal id, a Room id, or a Student id from
 * the request. Request quotas do not apply: every running conversation's Agent
 * reaches the API from one internal address.
 */
export const liveAgentWorkerRoutes: FastifyPluginAsyncZod = async (fastify) => {
  fastify.decorateRequest('liveAgentSessionGrant', null)
  fastify.addHook('onRequest', async (request) => {
    const authorization = request.headers.authorization
    const liveAgentSessionToken = authorization?.startsWith('Bearer ')
      ? authorization.slice('Bearer '.length).trim()
      : null
    if (!liveAgentSessionToken)
      httpError(StatusCodes.UNAUTHORIZED, 'live agent session token required')
    const grant = await fastify.liveAgentSessionRepository.resolve(
      liveAgentSessionToken,
    )
    // An unknown token belongs to an ended or expired Live Session.
    if (!grant)
      httpError(
        StatusCodes.UNAUTHORIZED,
        'live agent session token is unknown or revoked',
      )
    request.liveAgentSessionGrant = grant
    request.log.info({
      liveSessionId: grant.liveSessionId,
      rehearsalId: grant.rehearsalId,
      roomId: grant.roomId,
      route: request.routeOptions.url,
    }, 'live agent request')
  })

  function requireGrant(grant: LiveAgentSessionGrant | null) {
    if (!grant)
      httpError(StatusCodes.UNAUTHORIZED, 'live agent session token required')
    return grant
  }

  fastify.get(
    '/session',
    {
      config: HTTP_RATE_LIMIT_EXEMPT_ROUTE_CONFIG,
      schema: {
        response: {
          [StatusCodes.OK]: LiveAgentSessionContextSchema,
          ...describeHttpErrorResponses(
            RehearsalLifecycleHttpErrorResponseSchema,
            LiveAgentHttpErrorResponseSchema,
          ),
        },
      },
    },
    async (request, reply) => {
      return replyWithDomainResult(
        reply,
        await readLiveAgentSessionContext(
          fastify,
          requireGrant(request.liveAgentSessionGrant),
        ),
      )
    },
  )

  fastify.post(
    '/session/messages',
    {
      config: HTTP_RATE_LIMIT_EXEMPT_ROUTE_CONFIG,
      schema: {
        body: LiveAgentTranscriptAppendCommandSchema,
        response: {
          [StatusCodes.CREATED]: LiveAgentTranscriptAppendResultSchema,
          ...describeHttpErrorResponses(
            RehearsalLifecycleHttpErrorResponseSchema,
            RehearsalMessageHttpErrorResponseSchema,
          ),
        },
      },
    },
    async (request, reply) => {
      return replyWithDomainResult(
        reply.code(StatusCodes.CREATED),
        await appendLiveAgentTranscriptMessage(
          fastify,
          requireGrant(request.liveAgentSessionGrant),
          request.body,
        ),
      )
    },
  )

  fastify.post(
    '/session/runtime',
    {
      config: HTTP_RATE_LIMIT_EXEMPT_ROUTE_CONFIG,
      schema: {
        body: LiveAgentRuntimeReportCommandSchema,
        response: { [StatusCodes.OK]: LiveAgentReportResultSchema },
      },
    },
    async (request, reply) => {
      return replyWithDomainResult(
        reply,
        await recordLiveAgentRuntime(
          fastify,
          requireGrant(request.liveAgentSessionGrant),
          request.body,
        ),
      )
    },
  )

  // Ends the attempt: the token is revoked once this returns.
  fastify.post(
    '/session/failure',
    {
      config: HTTP_RATE_LIMIT_EXEMPT_ROUTE_CONFIG,
      schema: {
        body: LiveAgentFailureReportCommandSchema,
        response: { [StatusCodes.CREATED]: LiveAgentReportResultSchema },
      },
    },
    async (request, reply) => {
      return replyWithDomainResult(
        reply.code(StatusCodes.CREATED),
        await recordLiveAgentFailure(
          fastify,
          requireGrant(request.liveAgentSessionGrant),
          request.body,
        ),
      )
    },
  )
}

export default liveAgentRoutes
