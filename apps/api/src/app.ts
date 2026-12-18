import { join } from 'node:path'
import AutoLoad from '@fastify/autoload'
import FastifySwagger from '@fastify/swagger'
import FastifySwaggerUi from '@fastify/swagger-ui'
import type { AutoloadPluginOptions } from '@fastify/autoload'
import type { FastifyPluginAsync, FastifyServerOptions } from 'fastify'
import { jsonSchemaTransform } from 'fastify-type-provider-zod'
import { EnvOptions } from './config/environment.js'
import FastifyEnv from '@fastify/env'
import fastifyStatic from '@fastify/static'
import FastifyHelmet from '@fastify/helmet'
import FastifyRateLimit from '@fastify/rate-limit'
import { buildHttpRateLimitPluginOptions } from './transport/http-rate-limit.js'
import {
  buildHttpSecurityHeaderOptions,
  REHEARSAL_PERMISSIONS_POLICY,
} from './transport/http-security-headers.js'

export type AppOptions = FastifyServerOptions & Partial<AutoloadPluginOptions>
const app: FastifyPluginAsync<AppOptions> = async (
  fastify,
  opts
): Promise<void> => {
  await fastify.register(FastifyEnv, EnvOptions)
  await fastify.register(FastifyRateLimit, buildHttpRateLimitPluginOptions(fastify))
  // First, so the headers are already on the reply when any later hook, such
  // as authentication, refuses the request.
  await fastify.register(FastifyHelmet, buildHttpSecurityHeaderOptions(fastify.config.LIVEKIT_URL))
  fastify.addHook('onRequest', async (_request, reply) => {
    reply.header('Permissions-Policy', REHEARSAL_PERMISSIONS_POLICY)
  })
  // Rehearsal media (avatars, backgrounds, animations). The SPA is served
  // from this same origin, so the browser loads these without CORS. The web
  // client plugin owns the `reply.sendFile` decorator.
  await fastify.register(fastifyStatic, {
    root: join(import.meta.dirname, '..', 'public'),
    prefix: '/assets/',
    decorateReply: false,
  })

  // Rehearsal infrastructure, decorators, and shared hooks. Domain modules
  // remain outside autoload roots.
  await fastify.register(AutoLoad, {
    dir: join(import.meta.dirname, 'plugins', 'app'),
    options: opts
  })

  await fastify.register(FastifySwagger, {
    openapi: {
      info: {
        title: 'Rehearsal API',
        version: '0.1.0'
      }
    },
    transform: jsonSchemaTransform
  })
  // Every supported file below this root must default-export a route plugin.
  await fastify.register(AutoLoad, {
    dir: join(import.meta.dirname, 'routes'),
    options: opts
  })

  // The OpenAPI document is still generated (`fastify.swagger()`); production
  // serves neither it nor the UI unless explicitly asked to.
  if (isApiDocumentationServed(fastify.config.API_DOCUMENTATION_ENABLED)) {
    await fastify.register(FastifySwaggerUi, {
      routePrefix: '/documentation',
      uiConfig: {
        docExpansion: 'full',
        deepLinking: false
      },
      staticCSP: true
    })
  }
}

export function isApiDocumentationServed(configured: boolean | undefined) {
  return configured ?? process.env.NODE_ENV !== 'production'
}

export default app
export { app }
