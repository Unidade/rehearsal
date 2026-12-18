import { fromNodeHeaders } from 'better-auth/node'
import type { FastifyPluginAsync } from 'fastify'
import fp from 'fastify-plugin'
import { StatusCodes } from 'http-status-codes'
import { UserRoleSchema, type UserRole } from '@rehearsal/shared'
import { BETTER_AUTH_CLIENT_ADDRESS_HEADER, createAuth, type Auth } from '../../auth/auth.js'
import { HttpError } from '../../shared/http/http-error.js'
import { createFailedSessionRateLimiter } from '../../transport/http-rate-limit.js'

export type Actor = {
  userId: string
  role: UserRole
}

declare module 'fastify' {
  interface FastifyInstance {
    auth: Auth
  }

  interface FastifyRequest {
    actor: Actor
  }
}

/**
 * Only the API is guarded by the browser session. Everything else Fastify
 * serves — the SPA document, its chunks, public icons, Rehearsal media, and the
 * API documentation — is public, so a signed-out user can load the login page.
 */
function isSessionProtectedApiPath(pathname: string): boolean {
  if (!pathname.startsWith('/api/')) return false
  return !(
    pathname.startsWith('/api/auth/') ||
    pathname === '/api/health' ||
    // The LiveKit Agent worker is a server-side process with no browser
    // session. It authenticates per request with the Live Agent Session Token
    // its job was dispatched with; see live-agent.routes.ts.
    pathname.startsWith('/api/live-agent/')
  )
}

const authenticationPlugin: FastifyPluginAsync = async (fastify) => {
  const auth = createAuth(fastify.db, fastify.config.BETTER_AUTH_SECRET, fastify.config.PUBLIC_URL, {
    signInAttemptsPerMinute: fastify.config.API_RATE_LIMIT_SIGN_IN_ATTEMPTS_PER_MINUTE,
  })
  const limitFailedSession = createFailedSessionRateLimiter(fastify)

  fastify.decorate('auth', auth)
  fastify.decorateRequest('actor')

  fastify.route({
    method: ['GET', 'POST'],
    url: '/api/auth/*',
    async handler(request, reply) {
      const url = new URL(request.url, fastify.config.PUBLIC_URL)
      const headers = fromNodeHeaders(request.headers)
      headers.set(BETTER_AUTH_CLIENT_ADDRESS_HEADER, request.ip)
      const authRequestInit: RequestInit = {
        method: request.method,
        headers,
      }
      if (request.body) authRequestInit.body = JSON.stringify(request.body)
      const authRequest = new Request(url.toString(), authRequestInit)
      const response = await auth.handler(authRequest)

      reply.status(response.status)
      response.headers.forEach((value, key) => {
        if (key !== 'set-cookie') reply.header(key, value)
      })
      // Better Auth names its wait `X-Retry-After`; clients and proxies read
      // the standard header.
      const retryAfter = response.headers.get('x-retry-after')
      if (response.status === StatusCodes.TOO_MANY_REQUESTS && retryAfter) reply.header('retry-after', retryAfter)
      // Sign-in and sign-out each set several cookies. A Fetch `Headers`
      // object folds them into one comma-joined value, which a browser would
      // read as a single malformed cookie, so each is forwarded on its own.
      const setCookies = response.headers.getSetCookie()
      if (setCookies.length > 0) reply.header('set-cookie', setCookies)
      return reply.send(response.body ? await response.text() : null)
    },
  })

  fastify.addHook('onRequest', async (request, reply) => {
    const pathname = new URL(request.url, fastify.config.PUBLIC_URL).pathname
    if (!isSessionProtectedApiPath(pathname)) return

    const session = await auth.api.getSession({
      headers: fromNodeHeaders(request.headers),
    })
    if (!session?.user.id) {
      await limitFailedSession.call(fastify, request, reply)
      throw new HttpError(401, 'authentication required')
    }

    const role = UserRoleSchema.safeParse(session.user.role)
    if (!role.success) {
      throw new HttpError(403, 'invalid user role')
    }
    request.actor = { userId: session.user.id, role: role.data }
  })
}

export default fp(authenticationPlugin, {
  name: 'authentication',
  dependencies: ['@fastify/env', '@fastify/rate-limit', 'database'],
})
