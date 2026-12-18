import { normalizeIP, type RateLimitOptions, type RateLimitPluginOptions } from '@fastify/rate-limit'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { StatusCodes } from 'http-status-codes'
import { HttpError } from '../shared/http/http-error.js'

/**
 * Every policy counts requests in a fixed one-minute window held in process
 * memory: the deployment runs one API instance, so no shared store is needed,
 * and a restart forgets the counts.
 */
const HTTP_RATE_LIMIT_WINDOW_MS = 60_000

/**
 * Keys each in-memory store keeps before evicting the least recently used, so
 * counter memory stays bounded however many users or addresses appear. A
 * policy's store holds one entry per actor or address seen in its window.
 */
const HTTP_RATE_LIMIT_STORE_KEY_CAPACITY = 10_000

/**
 * The stricter policies for requests that reach a paid provider. Each route
 * that carries one is counted only against it, never also against the
 * general API budget.
 */
export const HTTP_RATE_LIMIT_POLICY = {
  TYPED_STAKEHOLDER_TURN: 'typedStakeholderTurn',
  LIVE_ATTACHMENT: 'liveAttachment',
  INSTRUCTOR_PROVIDER_REQUEST: 'instructorProviderRequest',
} as const
export type HttpRateLimitPolicy = (typeof HTTP_RATE_LIMIT_POLICY)[keyof typeof HTTP_RATE_LIMIT_POLICY]

/**
 * Exempt from signed-in request limits: health, Agent worker calls and
 * Rehearsal event streams. The stream route still requires a valid session.
 */
export const HTTP_RATE_LIMIT_EXEMPT_ROUTE_CONFIG = { rateLimit: false } as const

/** Thrown into the application error handler, which answers with the shared `{ message }` body. */
function buildHttpRateLimitExceededError(_request: FastifyRequest, context: { after: string }) {
  return new HttpError(StatusCodes.TOO_MANY_REQUESTS, `too many requests; retry in ${context.after}`)
}

/**
 * The default budget counts signed-in users by identity. The API scope
 * applies it after authentication. Explicit route policies inherit these
 * options and use their own stores.
 */
export function buildHttpRateLimitPluginOptions(fastify: FastifyInstance): RateLimitPluginOptions {
  return {
    global: false,
    timeWindow: HTTP_RATE_LIMIT_WINDOW_MS,
    cache: HTTP_RATE_LIMIT_STORE_KEY_CAPACITY,
    max: fastify.config.API_RATE_LIMIT_AUTHENTICATED_PER_MINUTE,
    keyGenerator: (request) => request.actor.userId,
    errorResponseBuilder: buildHttpRateLimitExceededError,
  }
}

/** One address store for failed session checks across protected API routes. */
export function createFailedSessionRateLimiter(fastify: FastifyInstance) {
  return fastify.rateLimit({
    max: fastify.config.API_RATE_LIMIT_ANONYMOUS_PER_MINUTE,
    keyGenerator: (request) => normalizeIP(request.ip),
  })
}

function resolveHttpRateLimitPolicyMaximum(fastify: FastifyInstance, policy: HttpRateLimitPolicy) {
  switch (policy) {
    case HTTP_RATE_LIMIT_POLICY.TYPED_STAKEHOLDER_TURN:
      return fastify.config.API_RATE_LIMIT_TYPED_STAKEHOLDER_TURNS_PER_MINUTE
    case HTTP_RATE_LIMIT_POLICY.LIVE_ATTACHMENT:
      return fastify.config.API_RATE_LIMIT_LIVE_ATTACHMENTS_PER_MINUTE
    case HTTP_RATE_LIMIT_POLICY.INSTRUCTOR_PROVIDER_REQUEST:
      return fastify.config.API_RATE_LIMIT_INSTRUCTOR_PROVIDER_REQUESTS_PER_MINUTE
  }
}

/**
 * Route config for one of the stricter policies. The route gets its own store,
 * still keyed by actor, so the general budget is not consumed twice.
 */
export function describeHttpRateLimitRouteConfig(fastify: FastifyInstance, policy: HttpRateLimitPolicy) {
  return {
    rateLimit: {
      max: resolveHttpRateLimitPolicyMaximum(fastify, policy),
      timeWindow: HTTP_RATE_LIMIT_WINDOW_MS,
      cache: HTTP_RATE_LIMIT_STORE_KEY_CAPACITY,
    } satisfies RateLimitOptions,
  }
}
