import { drizzleAdapter } from '@better-auth/drizzle-adapter'
import { UI_LOCALE, UiLocaleSchema, USER_ROLE, UserRoleSchema } from '@rehearsal/shared'
import { betterAuth } from 'better-auth'
import type { AppDatabase } from '../db/database.js'
import * as schema from '../db/auth.schema.js'

/**
 * The only header Better Auth reads a client address from. The Fastify bridge
 * overwrites it on every request with the address Fastify resolved under
 * `TRUST_PROXY`, so a client can neither choose its own rate-limit bucket nor
 * fall into one bucket shared by everybody.
 */
export const BETTER_AUTH_CLIENT_ADDRESS_HEADER = 'x-rehearsal-client-address'

export type AuthRateLimitConfiguration = {
  signInAttemptsPerMinute: number
}

export function createAuth(
  db: AppDatabase,
  secret: string,
  baseURL: string,
  rateLimit: AuthRateLimitConfiguration,
) {
  return betterAuth({
    // The browser's origin: Fastify serves the SPA and the API together, or
    // Vite proxies both in host development. Sign-in from any other Origin is
    // refused, so removing CORS does not remove the origin check.
    baseURL,
    basePath: '/api/auth',
    trustedOrigins: [new URL(baseURL).origin],
    advanced: {
      // Better Auth skips the origin check under NODE_ENV=test unless this is
      // stated; stated, the tests exercise the same check production runs.
      disableOriginCheck: false,
      ipAddress: { ipAddressHeaders: [BETTER_AUTH_CLIENT_ADDRESS_HEADER] },
    },
    // Better Auth's own in-memory limiter covers every /api/auth route, keyed
    // by client address and path; the Fastify API limiter leaves these routes
    // to it. Its default sign-in rule allows 3 attempts per 10 seconds, which
    // a class signing in behind one university address exceeds, so sign-in
    // gets a one-minute window sized for a classroom.
    rateLimit: {
      // Stated, so the protection does not depend on NODE_ENV (Better Auth's
      // default enables it under production only).
      enabled: true,
      storage: 'memory',
      customRules: {
        '/sign-in/*': { window: 60, max: rateLimit.signInAttemptsPerMinute },
      },
    },
    database: drizzleAdapter(db, {
      provider: 'sqlite',
      schema,
    }),
    secret,
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
    },
    user: {
      additionalFields: {
        role: {
          type: [USER_ROLE.STUDENT, USER_ROLE.INSTRUCTOR],
          required: true,
          defaultValue: USER_ROLE.STUDENT,
          input: false,
          // The array `type` above only drives output typing; Better Auth's
          // to-zod conversion treats array types as `z.any()`, so the
          // validator is what actually enforces the enum at runtime.
          validator: {
            input: UserRoleSchema,
          },
        },
        locale: {
          type: [UI_LOCALE.ENGLISH, UI_LOCALE.BRAZILIAN_PORTUGUESE],
          required: true,
          defaultValue: UI_LOCALE.BRAZILIAN_PORTUGUESE,
          input: true,
          validator: {
            input: UiLocaleSchema,
          },
        },
      },
    },
  })
}

export type Auth = ReturnType<typeof createAuth>
