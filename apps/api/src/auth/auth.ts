import { drizzleAdapter } from '@better-auth/drizzle-adapter'
import { UI_LOCALE, UiLocaleSchema, USER_ROLE, UserRoleSchema } from '@rehearsal/shared'
import { betterAuth } from 'better-auth'
import type { AppDatabase } from '../db/database.js'
import * as schema from '../db/auth.schema.js'

export function createAuth(db: AppDatabase, secret: string, baseURL: string) {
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
