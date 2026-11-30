import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { onTestFinished, test } from 'vitest'
import { Result, TaggedError } from 'better-result'
import { sql } from 'drizzle-orm'
import { createDatabase, runDatabaseResultTransaction } from '../../src/db/database'
import { expectDomainResultError, expectDomainResultValue } from '../helpers/domain-result'

class DatabaseResultTransactionTestRefusal extends TaggedError('DatabaseResultTransactionTestRefusal') {}

async function createDatabaseResultTransactionFixture() {
  const directory = mkdtempSync(join(tmpdir(), 'rehearsal-result-transaction-'))
  const { db, client } = await createDatabase(join(directory, 'rehearsal.sqlite'))
  onTestFinished(() => {
    client.close()
    rmSync(directory, { recursive: true, force: true })
  })
  await client.execute('CREATE TABLE result_transaction_writes (label TEXT NOT NULL)')
  const countWrites = async () => Number((await client.execute('SELECT count(*) AS total FROM result_transaction_writes')).rows[0]?.total)
  return { db, countWrites }
}

test('a refused Result rolls back the writes that preceded it and is returned unchanged', async () => {
  const { db, countWrites } = await createDatabaseResultTransactionFixture()
  const refusal = new DatabaseResultTransactionTestRefusal()

  const refused = await runDatabaseResultTransaction(db, async (transaction) => {
    await transaction.run(sql`INSERT INTO result_transaction_writes (label) VALUES ('written before the refusal')`)
    return Result.err(refusal)
  })

  assert.equal(expectDomainResultError(refused, DatabaseResultTransactionTestRefusal), refusal)
  assert.equal(await countWrites(), 0)
})

test('an accepted Result commits its writes', async () => {
  const { db, countWrites } = await createDatabaseResultTransactionFixture()

  const accepted = await runDatabaseResultTransaction(db, async (transaction) => {
    await transaction.run(sql`INSERT INTO result_transaction_writes (label) VALUES ('committed')`)
    return Result.ok('committed')
  })

  assert.equal(expectDomainResultValue(accepted), 'committed')
  assert.equal(await countWrites(), 1)
})

test('an unexpected fault still rolls back and propagates as an exception', async () => {
  const { db, countWrites } = await createDatabaseResultTransactionFixture()

  await assert.rejects(runDatabaseResultTransaction(db, async (transaction) => {
    await transaction.run(sql`INSERT INTO result_transaction_writes (label) VALUES ('written before the fault')`)
    throw new Error('defect inside the transaction')
  }), /defect inside the transaction/)
  assert.equal(await countWrites(), 0)
})
