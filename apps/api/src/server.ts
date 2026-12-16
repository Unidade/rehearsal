/**
 * This file is here only to show you how to proceed if you would
 * like to run your application as a standalone executable.
 *
 * You can launch it with the command `npm run standalone`
 */

import Fastify from 'fastify'
import fp from 'fastify-plugin'

// Import library to exit fastify process, gracefully (if possible)
import closeWithGrace from 'close-with-grace'

// Import your application as a normal plugin.
import serviceApp from './app.js'
import { serializerCompiler, validatorCompiler, type ZodTypeProvider } from 'fastify-type-provider-zod'
import { resolveRequestCorrelationId } from './shared/observability/request-correlation.js'
import { resolveFastifyTrustProxy } from './config/environment.js'

/**
 * Do not use NODE_ENV to determine what logger (or any env related feature) to use
 * @see {@link https://www.youtube.com/watch?v=HMM7GJC5E2o}
 */
function getLoggerOptions() {
  // Only if the program is running in an interactive terminal
  if (process.stdout.isTTY) {
    return {
      level: 'info',
      transport: {
        target: 'pino-pretty',
        options: {
          translateTime: 'HH:MM:ss Z',
          ignore: 'pid,hostname'
        }
      }
    }
  }

  return { level: process.env.LOG_LEVEL ?? 'silent' }
}

/**
 * Fastify's default 1 MiB, stated. Scenario drafts and finalization batches
 * carry Instructor- and Student-authored text whose shared schemas set no
 * length bound, so no smaller limit can be derived from them.
 */
const FASTIFY_REQUEST_BODY_LIMIT_BYTES = 1_048_576

const app = Fastify({
  logger: {
    ...getLoggerOptions(),
    serializers: {
      req: (request) => ({ method: request.method }),
      err: (error) => ({ type: error.name, message: 'request failed', stack: '', status: error.statusCode }),
    },
  },
  trustProxy: resolveFastifyTrustProxy(process.env.TRUST_PROXY),
  bodyLimit: FASTIFY_REQUEST_BODY_LIMIT_BYTES,
  // Validated inbound ids are kept; others get a UUID unique across API processes.
  requestIdHeader: false,
  genReqId: resolveRequestCorrelationId,
  // Apply recommended timeouts to prevent slow or idle clients from holding connections open
  connectionTimeout: 120_000,
  requestTimeout: 60_000,
  keepAliveTimeout: 10_000,
  http: {
    headersTimeout: 15_000
  },
  ajv: {
    customOptions: {
      coerceTypes: true, // change type of data to match type keyword
      removeAdditional: 'all' // Remove additional body properties
    }
  }
}).withTypeProvider<ZodTypeProvider>()

async function init() {
  app.setValidatorCompiler(validatorCompiler)
  app.setSerializerCompiler(serializerCompiler)
  // Register your application as a normal plugin.
  // fp must be used to override default error handler
  app.register(fp(serviceApp))

  // Delay is the number of milliseconds for the graceful close to finish
  closeWithGrace(
    async ({ err }) => {
      if (err != null) {
        app.log.error(err)
      }

      await app.close()
    }
  )

  await app.ready()

  try {
    // Start listening.
    // Validated and defaulted by @fastify/env, which has run by now. The
    // fallbacks mirror the schema defaults and only satisfy the optional type.
    await app.listen({
      host: app.config.HOST ?? '0.0.0.0',
      port: app.config.PORT ?? 3001
    })
  } catch (err) {
    app.log.error(err)
    process.exit(1)
  }
}

init()
