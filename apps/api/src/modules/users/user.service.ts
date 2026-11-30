import { runDatabaseWriteTransaction } from '../../db/database.js'
import { randomUUID } from 'node:crypto'
import { hashPassword } from 'better-auth/crypto'
import { Result, TaggedError } from 'better-result'
import { and, eq } from 'drizzle-orm'
import { USER_ROLE, type UserRole } from '@rehearsal/shared'
import { account, user } from '../../db/auth.schema.js'
import type { AppDatabase } from '../../db/database.js'

export type ProvisionUserInput = {
  name: string
  email: string
  password: string
  role: UserRole
}

export type ProvisionedUser = {
  id: string
  name: string
  email: string
  role: UserRole
  created: boolean
}

export const USER_ERROR_NAME = {
  EMAIL_ALREADY_REGISTERED: 'UserEmailAlreadyRegisteredError',
} as const

export class UserEmailAlreadyRegisteredError extends TaggedError(
  USER_ERROR_NAME.EMAIL_ALREADY_REGISTERED,
)<{
  email: string
}> {}

export function normalizeProvisionInput(
  input: ProvisionUserInput,
): ProvisionUserInput {
  const name = input.name.trim()
  const email = input.email.trim().toLowerCase()

  if (!name) throw new Error('name is required')
  if (!email.includes('@')) throw new Error('a valid email is required')
  if (input.password.length < 8)
    throw new Error('password must have at least 8 characters')
  if (input.role !== USER_ROLE.STUDENT && input.role !== USER_ROLE.INSTRUCTOR) {
    throw new Error(
      `role must be ${USER_ROLE.STUDENT} or ${USER_ROLE.INSTRUCTOR}`,
    )
  }

  return { name, email, password: input.password, role: input.role }
}

/**
 * Creates a credential-backed account for one Instructor or Student.
 *
 * `reject` keeps the HTTP surface honest about duplicate emails, while
 * `update` lets the provisioning CLI repair name, role, or
 * password without touching the database by hand.
 */
export async function provisionUser(
  db: AppDatabase,
  input: ProvisionUserInput,
  options: { onExisting: 'reject' | 'update' } = { onExisting: 'reject' },
): Promise<Result<ProvisionedUser, UserEmailAlreadyRegisteredError>> {
  const { name, email, password, role } = normalizeProvisionInput(input)

  const existing = await db
    .select({ id: user.id })
    .from(user)
    .where(eq(user.email, email))
    .get()
  if (existing && options.onExisting === 'reject')
    return Result.err(new UserEmailAlreadyRegisteredError({ email }))

  const userId = existing?.id ?? randomUUID()
  const passwordHash = await hashPassword(password)
  const now = new Date()

  await runDatabaseWriteTransaction(db, async (tx) => {
    if (existing) {
      await tx
        .update(user)
        .set({ name, role, emailVerified: true, updatedAt: now })
        .where(eq(user.id, userId))
        .run()
    } else {
      await tx
        .insert(user)
        .values({
          id: userId,
          name,
          email,
          emailVerified: true,
          role,
          createdAt: now,
          updatedAt: now,
        })
        .run()
    }

    const credential = await tx
      .select({ id: account.id })
      .from(account)
      .where(
        and(eq(account.userId, userId), eq(account.providerId, 'credential')),
      )
      .get()

    if (credential) {
      await tx
        .update(account)
        .set({ password: passwordHash, updatedAt: now })
        .where(eq(account.id, credential.id))
        .run()
    } else {
      await tx
        .insert(account)
        .values({
          id: randomUUID(),
          accountId: userId,
          providerId: 'credential',
          userId,
          password: passwordHash,
          createdAt: now,
          updatedAt: now,
        })
        .run()
    }
  })

  return Result.ok({ id: userId, name, email, role, created: !existing })
}
