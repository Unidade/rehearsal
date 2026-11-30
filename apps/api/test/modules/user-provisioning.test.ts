import assert from 'node:assert/strict'
import { onTestFinished, test } from 'vitest'
import { eq } from 'drizzle-orm'
import { verifyPassword } from 'better-auth/crypto'
import { account, user } from '../../src/db/auth.schema'
import {
  provisionUser,
  UserEmailAlreadyRegisteredError,
} from '../../src/modules/users/user.service'
import { expectDomainResultError, expectDomainResultValue } from '../helpers/domain-result'
import { buildRehearsalTestServer, seedAfterBootReconciliationCommit } from '../helpers/rehearsal-test-server'

test('user provisioning creates credentials, rejects duplicates, and repairs on update', async () => {
  const server = await buildRehearsalTestServer()
  const { app } = server
  onTestFinished(() => server.closeRehearsalTestServer())
  const db = app.db

  const created = expectDomainResultValue(await seedAfterBootReconciliationCommit(() =>
    provisionUser(db, {
      name: '  Aluno  ',
      email: '  Aluno@Teste.com ',
      password: 'senha12345678',
      role: 'student',
    }),
  ))
  assert.equal(created.created, true)
  assert.equal(created.email, 'aluno@teste.com', 'email is normalized')
  assert.equal(created.name, 'Aluno', 'name is trimmed')

  const stored = await db.select().from(user).where(eq(user.id, created.id)).get()
  assert.equal(stored?.role, 'student')
  assert.equal(stored?.emailVerified, true)

  const credential = await db.select().from(account).where(eq(account.userId, created.id)).get()
  assert.equal(credential?.providerId, 'credential')
  assert.ok(
    await verifyPassword({ hash: credential?.password ?? '', password: 'senha12345678' }),
    'the stored credential verifies the provisioned password',
  )

  // The HTTP default refuses to overwrite an existing account.
  expectDomainResultError(
    await provisionUser(db, {
      name: 'Outro',
      email: 'aluno@teste.com',
      password: 'outrasenha123',
      role: 'student',
    }),
    UserEmailAlreadyRegisteredError,
  )

  const updated = expectDomainResultValue(await provisionUser(
    db,
    { name: 'Aluno Promovido', email: 'aluno@teste.com', password: 'novasenha123', role: 'instructor' },
    { onExisting: 'update' },
  ))
  assert.equal(updated.created, false)
  assert.equal(updated.id, created.id, 'the account is reused instead of duplicated')

  const promoted = await db.select().from(user).where(eq(user.id, created.id)).get()
  assert.equal(promoted?.role, 'instructor')
  assert.equal(promoted?.name, 'Aluno Promovido')

  const rotated = await db.select().from(account).where(eq(account.userId, created.id)).all()
  assert.equal(rotated.length, 1, 'password rotation does not add a second credential')
  assert.ok(await verifyPassword({ hash: rotated[0].password ?? '', password: 'novasenha123' }))

  await assert.rejects(
    provisionUser(db, { name: 'Curto', email: 'curto@teste.com', password: 'curta', role: 'student' }),
    /at least 8 characters/,
  )
  await assert.rejects(
    provisionUser(db, { name: 'Sem email', email: 'invalido', password: 'senha12345678', role: 'student' }),
    /valid email/,
  )
})
