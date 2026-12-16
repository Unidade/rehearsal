import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { onTestFinished, test } from 'vitest'
import { Result, TaggedError } from 'better-result'
import { sql } from 'drizzle-orm'
import { createDatabase, runDatabaseResultTransaction } from '../../src/db/database'
import {
  OPERATIONAL_DURATION_METRIC,
  operationalMetrics,
  SQLITE_WRITE_ATTEMPT_OUTCOME,
} from '../../src/shared/observability/operational-metrics'

class WriteMetricsTestRefusal extends TaggedError('WriteMetricsTestRefusal') {}

async function createWriteMetricsFixture() {
  const directory = mkdtempSync(join(tmpdir(), 'rehearsal-write-metrics-'))
  const { db, client } = await createDatabase(join(directory, 'rehearsal.sqlite'))
  onTestFinished(() => {
    client.close()
    rmSync(directory, { recursive: true, force: true })
  })
  await client.execute('CREATE TABLE write_metrics_probe (label TEXT NOT NULL)')
  return { db }
}

function writeAttemptCount(outcome: string): number {
  return (
    operationalMetrics
      .snapshot()
      .durations.find(
        (series) =>
          series.metric === OPERATIONAL_DURATION_METRIC.SQLITE_WRITE_TRANSACTION &&
          series.dimensions.outcome === outcome,
      )?.count ?? 0
  )
}

test('each write attempt is timed by its outcome, and the writer queue wait is recorded', async () => {
  const { db } = await createWriteMetricsFixture()
  const committedBefore = writeAttemptCount(SQLITE_WRITE_ATTEMPT_OUTCOME.COMMITTED)
  const rolledBackBefore = writeAttemptCount(SQLITE_WRITE_ATTEMPT_OUTCOME.ROLLED_BACK)
  const failedBefore = writeAttemptCount(SQLITE_WRITE_ATTEMPT_OUTCOME.FAILED)

  await runDatabaseResultTransaction(db, async (transaction) => {
    await transaction.run(sql`INSERT INTO write_metrics_probe (label) VALUES ('kept')`)
    return Result.ok('kept')
  })
  await runDatabaseResultTransaction(db, async (transaction) => {
    await transaction.run(sql`INSERT INTO write_metrics_probe (label) VALUES ('refused')`)
    return Result.err(new WriteMetricsTestRefusal())
  })
  await assert.rejects(
    runDatabaseResultTransaction(db, async () => {
      throw new Error('defect inside the transaction')
    }),
    /defect inside the transaction/,
  )

  assert.equal(writeAttemptCount(SQLITE_WRITE_ATTEMPT_OUTCOME.COMMITTED), committedBefore + 1)
  assert.equal(writeAttemptCount(SQLITE_WRITE_ATTEMPT_OUTCOME.ROLLED_BACK), rolledBackBefore + 1)
  assert.equal(writeAttemptCount(SQLITE_WRITE_ATTEMPT_OUTCOME.FAILED), failedBefore + 1)
  assert.ok(
    operationalMetrics
      .snapshot()
      .durations.some(
        (series) => series.metric === OPERATIONAL_DURATION_METRIC.SQLITE_WRITER_QUEUE_WAIT,
      ),
  )
})
