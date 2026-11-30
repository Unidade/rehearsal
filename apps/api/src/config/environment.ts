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
    };
  }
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
