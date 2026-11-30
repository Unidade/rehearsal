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

export type AppOptions = FastifyServerOptions & Partial<AutoloadPluginOptions>
const app: FastifyPluginAsync<AppOptions> = async (
  fastify,
  opts
): Promise<void> => {
  await fastify.register(FastifyEnv, EnvOptions)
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

  await fastify.register(FastifySwaggerUi, {
    routePrefix: '/documentation',
    uiConfig: {
      docExpansion: 'full',
      deepLinking: false
    },
    staticCSP: true
  })
}

export default app
export { app }
