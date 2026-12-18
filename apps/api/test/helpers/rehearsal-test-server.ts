import { createClient, type Client } from '@libsql/client'
import { drizzle } from 'drizzle-orm/libsql'
import { migrate } from 'drizzle-orm/libsql/migrator'
import Fastify from 'fastify'
import fp from 'fastify-plugin'
import type { FastifyInstance } from 'fastify'
import {
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod'
import serviceApp from '../../src/app'
import { resolveFastifyTrustProxy } from '../../src/config/environment'
import { IN_MEMORY_SQLITE_DATABASE_PATH } from '../../src/db/database'

/**
 * Credentials for every external provider are stripped so a test server can
 * never reach one: the LiveKit gateway boots unconfigured and refuses sessions
 * with 503, and the stakeholder language model gateway refuses without a key.
 * The `pnpm test` script wraps vitest in dotenvx with the real `.env` files,
 * so these may otherwise arrive through the process environment.
 */
const EXTERNAL_PROVIDER_ENV_KEYS = [
  'DEEPSEEK_API_KEY',
  'FISH_API_KEY',
  'LIVEKIT_URL',
  'LIVEKIT_SERVER_URL',
  'LIVEKIT_API_KEY',
  'LIVEKIT_API_SECRET',
] as const

const TEST_BETTER_AUTH_SECRET =
  'test-secret-that-is-longer-than-thirty-two-characters'

/**
 * A minimal SPA build: `index.html`, one hashed chunk, and one public file.
 * The real web build may or may not exist when the API suite runs, so every
 * test server serves this fixture instead.
 */
export const REHEARSAL_TEST_WEB_CLIENT_ROOT = new URL(
  '../fixtures/web-client',
  import.meta.url,
).pathname

export type RehearsalTestServer = {
  app: FastifyInstance
  /** Closes the server and leaves the disposable database to the next one. */
  closeRehearsalTestServer(): Promise<void>
}

/** Retry only the shared-cache writer lock when seeding a test server. */
export async function seedAfterBootReconciliationCommit<Result>(
  seed: () => Promise<Result>,
): Promise<Result> {
  for (let attempt = 0; attempt < 12; attempt++) {
    try {
      return await seed()
    } catch (error) {
      const code =
        (error as { code?: string } | null)?.code ??
        (error as { cause?: { code?: string } | null })?.cause?.code
      if (code !== 'SQLITE_LOCKED') throw error
      await new Promise((resolve) => setTimeout(resolve, 25))
    }
  }
  throw new Error(
    'SQLite shared-cache write lock was never released after boot',
  )
}

/** Keep the shared in-memory database alive and rebuild it for each test server.
 * Vitest isolates test files in separate processes.
 */
let keeperClient: Client | null = null

async function acquireRehearsalDatabase(): Promise<Client> {
  if (keeperClient === null)
    keeperClient = createClient({ url: IN_MEMORY_SQLITE_DATABASE_PATH })
  await keeperClient.execute('PRAGMA foreign_keys = OFF')
  const names = await keeperClient.execute(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
  )
  for (const row of names.rows)
    await keeperClient.execute(`DROP TABLE "${String(row.name)}"`)
  await migrate(drizzle(keeperClient), {
    migrationsFolder: new URL('../../drizzle', import.meta.url).pathname,
  })
  await keeperClient.execute('PRAGMA foreign_keys = ON')
  return keeperClient
}

/**
 * Boots the production application exactly as the standalone server does —
 * the same `src/app.ts` plugin chain (environment validation, database,
 * authentication, Live Agent, reconciler, web client, autoloaded routes) — over a
 * disposable in-memory SQLite database wiped clean for this server.
 */
export async function buildRehearsalTestServer(
  options: { webClientRoot?: string; databasePath?: string; trustProxy?: string } = {},
): Promise<RehearsalTestServer> {
  for (const key of EXTERNAL_PROVIDER_ENV_KEYS) delete process.env[key]
  process.env.WEB_CLIENT_ROOT =
    options.webClientRoot ?? REHEARSAL_TEST_WEB_CLIENT_ROOT
  process.env.DATABASE_PATH =
    options.databasePath ?? IN_MEMORY_SQLITE_DATABASE_PATH
  process.env.BETTER_AUTH_SECRET = TEST_BETTER_AUTH_SECRET
  process.env.PUBLIC_URL = 'http://localhost:5173'

  if (options.databasePath) {
    const client = createClient({ url: `file:${options.databasePath}` })
    await migrate(drizzle(client), {
      migrationsFolder: new URL('../../drizzle', import.meta.url).pathname,
    })
    client.close()
  } else {
    await acquireRehearsalDatabase()
  }

  // The test timeout bounds boot. Autoload imports the application through tsx
  // in each fork, so the first boot in a fork of the full parallel suite can
  // exceed Fastify's 10 s plugin timeout on a loaded machine. The plugin body
  // then keeps registering on a booted root, and the run reports only "Root
  // plugin has already booted".
  const app = Fastify({
    logger: false,
    pluginTimeout: 0,
    trustProxy: resolveFastifyTrustProxy(options.trustProxy),
  }).withTypeProvider<ZodTypeProvider>()
  app.setValidatorCompiler(validatorCompiler)
  app.setSerializerCompiler(serializerCompiler)
  app.register(fp(serviceApp))

  try {
    await app.ready()
  } catch (error) {
    await app.close()
    throw error
  }

  return {
    app,
    async closeRehearsalTestServer() {
      await app.close()
    },
  }
}
