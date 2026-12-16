import type { FastifyEnvOptions } from '@fastify/env'

declare module 'fastify' {
  interface FastifyInstance {
    config: {
      DATABASE_PATH: string,
      BETTER_AUTH_SECRET: string,
      PUBLIC_URL: string,
      DEEPSEEK_API_KEY?: string,
      /** Fish Audio text-to-speech, used by the API only for authoring voice previews. */
      FISH_API_KEY?: string,
      /**
       * LiveKit signalling URL as the BROWSER reaches it, e.g.
       * wss://<project>.livekit.cloud. Handed to the Student's client.
       */
      LIVEKIT_URL?: string,
      /**
       * LiveKit server API as the API itself reaches it. Only needed when that
       * differs from `LIVEKIT_URL` — self-hosting behind a reverse proxy, where
       * the browser resolves a public hostname and this process resolves a
       * container name. Defaults to `LIVEKIT_URL`.
       */
      LIVEKIT_SERVER_URL?: string,
      LIVEKIT_API_KEY?: string,
      LIVEKIT_API_SECRET?: string,
      AI_DEBUG: boolean,
      /**
       * Optional here only so that a test can decorate `config` with the
       * handful of values it cares about. The schema below gives all four a
       * default, so at runtime they are always set.
       */
      HOST?: string,
      PORT?: number,
      /**
       * Read directly from `process.env` by server.ts's logger factory and by
       * plugins/app/omit-health-logs.ts, both of which run before the plugin
       * tree exists and so cannot reach this object. Declared here anyway so
       * the schema validates them — LOG_LEVEL against pino's levels — and one
       * file documents the API's whole environment.
       */
      LOG_LEVEL?: string,
      LOG_HEALTH_ENDPOINTS?: boolean,
      /**
       * The web SPA build Fastify serves. Unset, it is the workspace's
       * `apps/web/dist`, and the API runs without a SPA when that is missing.
       */
      WEB_CLIENT_ROOT?: string,
      /**
       * Which reverse proxy hops Fastify trusts for the client address and
       * protocol, read by server.ts before this object exists, like LOG_LEVEL.
       * Unset, nothing is trusted and `request.ip` is the socket peer. See
       * https://fastify.dev/docs/latest/Reference/Server/#trustproxy.
       */
      TRUST_PROXY?: string,
      /**
       * Serves Swagger UI and `/documentation/json`. Unset, documentation is
       * served everywhere except under NODE_ENV=production.
       */
      API_DOCUMENTATION_ENABLED?: boolean,
      /** Requests per minute for one signed-in user across the API. */
      API_RATE_LIMIT_AUTHENTICATED_PER_MINUTE: number,
      /** Requests per minute for one client address without a signed-in user. */
      API_RATE_LIMIT_ANONYMOUS_PER_MINUTE: number,
      /** Typed Stakeholder turns per minute for one Student. */
      API_RATE_LIMIT_TYPED_STAKEHOLDER_TURNS_PER_MINUTE: number,
      /** Live voice attachments per minute for one Student. */
      API_RATE_LIMIT_LIVE_ATTACHMENTS_PER_MINUTE: number,
      /** Speech previews and prompt drafts per minute for one Instructor. */
      API_RATE_LIMIT_INSTRUCTOR_PROVIDER_REQUESTS_PER_MINUTE: number,
      /** Better Auth sign-in attempts per minute from one client address. */
      API_RATE_LIMIT_SIGN_IN_ATTEMPTS_PER_MINUTE: number,
    };
  }
}

/**
 * `TRUST_PROXY` names the reverse proxy hops whose forwarding headers Fastify
 * believes: a hop count such as `1`, or comma-separated addresses and CIDR
 * ranges. Unset, nothing is trusted and `request.ip` is the socket peer, which
 * is right only when clients connect to Fastify directly. server.ts reads it
 * from `process.env`, like the logger options, because Fastify must be
 * constructed with it.
 */
export function resolveFastifyTrustProxy(
  value: string | undefined,
): boolean | string | ((address: string, hop: number) => boolean) {
  const setting = value?.trim() ?? ''
  if (setting === '' || setting === 'false') return false
  if (/^\d+$/.test(setting)) {
    // Fastify's own meaning of a hop count, spelled as the function its types accept.
    const trustedHopCount = Number(setting)
    return (_address, hop) => hop < trustedHopCount
  }
  return setting
}

export const envSchema = {
  type: 'object',
  required: ['DATABASE_PATH', 'BETTER_AUTH_SECRET', 'PUBLIC_URL'],
  properties: {
    DATABASE_PATH: {
      type: 'string',
    },
    BETTER_AUTH_SECRET: {
      type: 'string',
      minLength: 32,
    },
    PUBLIC_URL: {
      type: 'string',
      pattern: '^https?://',
    },
    DEEPSEEK_API_KEY: {
      type: 'string',
    },
    FISH_API_KEY: {
      type: 'string',
    },
    LIVEKIT_URL: {
      type: 'string',
      pattern: '^wss?://',
    },
    LIVEKIT_SERVER_URL: {
      type: 'string',
      pattern: '^(wss?|https?)://',
    },
    LIVEKIT_API_KEY: {
      type: 'string',
    },
    LIVEKIT_API_SECRET: {
      type: 'string',
    },
    AI_DEBUG: {
      type: 'boolean',
      default: false,
    },
    HOST: {
      type: 'string',
      default: '0.0.0.0',
    },
    PORT: {
      type: 'number',
      default: 3001,
    },
    LOG_LEVEL: {
      type: 'string',
      enum: ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'],
      default: 'silent',
    },
    LOG_HEALTH_ENDPOINTS: {
      type: 'boolean',
      default: false,
    },
    WEB_CLIENT_ROOT: {
      type: 'string',
      minLength: 1,
    },
    TRUST_PROXY: {
      type: 'string',
    },
    API_DOCUMENTATION_ENABLED: {
      type: 'boolean',
    },
    API_RATE_LIMIT_AUTHENTICATED_PER_MINUTE: {
      type: 'integer',
      minimum: 1,
      default: 120,
    },
    API_RATE_LIMIT_ANONYMOUS_PER_MINUTE: {
      type: 'integer',
      minimum: 1,
      default: 60,
    },
    API_RATE_LIMIT_TYPED_STAKEHOLDER_TURNS_PER_MINUTE: {
      type: 'integer',
      minimum: 1,
      default: 15,
    },
    API_RATE_LIMIT_LIVE_ATTACHMENTS_PER_MINUTE: {
      type: 'integer',
      minimum: 1,
      default: 10,
    },
    API_RATE_LIMIT_INSTRUCTOR_PROVIDER_REQUESTS_PER_MINUTE: {
      type: 'integer',
      minimum: 1,
      default: 10,
    },
    API_RATE_LIMIT_SIGN_IN_ATTEMPTS_PER_MINUTE: {
      type: 'integer',
      minimum: 1,
      default: 30,
    },
  },
}

/**
 * Validates the process environment only. dotenvx has already decrypted and
 * checked the `.env` files before the process started (`dev`, `start`, and
 * `test` run under `dotenvx run`; Compose passes plain variables), so this
 * plugin never reads a file itself.
 */
export const EnvOptions: FastifyEnvOptions = {
  confKey: 'config',
  schema: envSchema,
  dotenv: false,
}
