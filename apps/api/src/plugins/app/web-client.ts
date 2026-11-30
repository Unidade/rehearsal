import { existsSync } from 'node:fs'
import { relative, resolve, sep } from 'node:path'
import fastifyStatic from '@fastify/static'
import type { FastifyPluginAsync, FastifyRequest } from 'fastify'
import fp from 'fastify-plugin'
import { StatusCodes } from 'http-status-codes'
import { sendValidatedHttpErrorResponse } from '../../transport/http-error-reply.js'

/**
 * The web SPA's build output in this workspace. `src/plugins/app` and
 * `dist/plugins/app` sit at the same depth, so the path holds for `tsx` and
 * for the compiled server alike. A deployed image sets `WEB_CLIENT_ROOT`.
 */
const WEB_CLIENT_WORKSPACE_ROOT = resolve(import.meta.dirname, '..', '..', '..', '..', 'web', 'dist')

const WEB_CLIENT_INDEX_FILE = 'index.html'

/** Vite's content-hashed chunks (`build.assetsDir`); a name never changes content. */
const WEB_CLIENT_HASHED_CHUNK_DIRECTORY = 'static'
const WEB_CLIENT_HASHED_CHUNK_CACHE_CONTROL = 'public, max-age=31536000, immutable'
/** `index.html` and unhashed public files are revalidated against their ETag on every use. */
const WEB_CLIENT_REVALIDATED_FILE_CACHE_CONTROL = 'no-cache'

/**
 * Prefixes that never answer with the SPA document. A missing API route,
 * Rehearsal asset, or stale chunk must be a 404 its caller can recognize, not
 * an HTML page a module loader or `fetch` would choke on.
 */
const WEB_CLIENT_RESERVED_PATH_PREFIXES = ['/api', '/assets', '/static', '/documentation'] as const

function isWebClientReservedPath(pathname: string): boolean {
  return WEB_CLIENT_RESERVED_PATH_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  )
}

/**
 * A browser loading a page, as opposed to a script, image, or API call.
 * Browsers ask for `text/html` only when navigating.
 */
function isWebClientDocumentNavigation(request: FastifyRequest): boolean {
  if (request.method !== 'GET' && request.method !== 'HEAD') return false
  if (request.headers['sec-fetch-mode'] === 'navigate') return true
  return request.headers.accept?.includes('text/html') ?? false
}

/**
 * Serves the web SPA from the API's own origin: built files from the web
 * `dist/`, and `index.html` for any document navigation that no file or route
 * answers, so a deep link reaches the client router. Every other miss is a
 * JSON 404.
 *
 * Without a build — API-only development, where Vite serves the SPA — the API
 * runs without it, unless `WEB_CLIENT_ROOT` names a directory that is missing,
 * which is a broken deployment and fails the boot.
 */
const webClientPlugin: FastifyPluginAsync = async (fastify) => {
  const configuredRoot = fastify.config.WEB_CLIENT_ROOT
  const webClientRoot = configuredRoot ? resolve(configuredRoot) : WEB_CLIENT_WORKSPACE_ROOT
  const webClientAvailable = existsSync(resolve(webClientRoot, WEB_CLIENT_INDEX_FILE))
  if (!webClientAvailable && configuredRoot) {
    throw new Error(`WEB_CLIENT_ROOT has no ${WEB_CLIENT_INDEX_FILE}: ${webClientRoot}`)
  }

  if (webClientAvailable) {
    // The only registration that decorates `reply.sendFile`; the Rehearsal
    // asset registration in app.ts opts out.
    await fastify.register(fastifyStatic, {
      root: webClientRoot,
      prefix: '/',
      // One route per file of the immutable build instead of a catch-all, so
      // every other path, directories included, reaches the 404 handler.
      wildcard: false,
      index: false,
      cacheControl: false,
      setHeaders: (reply, filePath) => {
        const chunkDirectory = relative(webClientRoot, filePath).split(sep)[0]
        reply.header(
          'Cache-Control',
          chunkDirectory === WEB_CLIENT_HASHED_CHUNK_DIRECTORY
            ? WEB_CLIENT_HASHED_CHUNK_CACHE_CONTROL
            : WEB_CLIENT_REVALIDATED_FILE_CACHE_CONTROL,
        )
      },
    })
  } else {
    fastify.log.warn({ webClientRoot }, 'web client build not found; the API serves no SPA')
  }

  fastify.setNotFoundHandler((request, reply) => {
    const { pathname } = new URL(request.url, 'http://web-client.invalid')
    if (webClientAvailable && !isWebClientReservedPath(pathname) && isWebClientDocumentNavigation(request)) {
      // The same path answers HTML to a browser and 404 to anything else.
      reply.header('Vary', 'Accept, Sec-Fetch-Mode')
      return reply.sendFile(WEB_CLIENT_INDEX_FILE)
    }
    return sendValidatedHttpErrorResponse(reply, StatusCodes.NOT_FOUND, {
      message: `Route ${request.method}:${pathname} not found`,
    })
  })
}

export default fp(webClientPlugin, {
  name: 'web-client',
  dependencies: ['@fastify/env'],
})
