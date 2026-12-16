import { createClient } from '@libsql/client'
import type { Result } from 'better-result'
import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { drizzle } from 'drizzle-orm/libsql'
import * as authSchema from './auth.schema.js'
import * as domainSchema from './domain.schema.js'
import {
  OPERATIONAL_COUNTER_METRIC,
  OPERATIONAL_DURATION_METRIC,
  operationalMetrics,
  SQLITE_BUSY_CODE,
  SQLITE_WRITE_ATTEMPT_OUTCOME,
  type SqliteBusyCode,
  type SqliteWriteAttemptOutcome,
} from '../shared/observability/operational-metrics.js'

/**
 * A shared-cache in-memory database (https://sqlite.org/inmemorydb.html).
 * Every connection opened against this URL within a process joins the same
 * database, which ceases to exist when its last connection closes — so a
 * disposable database needs one keeper connection held open for its lifetime.
 */
export const IN_MEMORY_SQLITE_DATABASE_PATH = 'file::memory:?cache=shared'

export function isInMemorySqlitePath(value: string): boolean {
  return value.includes(':memory:')
}

function resolveDatabaseUrl(value: string): string {
  if (isInMemorySqlitePath(value))
    return value.startsWith('file:') ? value : `file:${value}`
  return `file:${resolve(value.replace(/^file:/, ''))}`
}

export async function createDatabase(databasePath: string) {
  const databaseUrl = resolveDatabaseUrl(databasePath)
  if (!isInMemorySqlitePath(databasePath))
    mkdirSync(dirname(resolve(databasePath.replace(/^file:/, ''))), {
      recursive: true,
    })

  const client = createClient({ url: databaseUrl })
  await client.execute('PRAGMA journal_mode = WAL')
  await client.execute('PRAGMA foreign_keys = ON')

  const db = Object.assign(
    drizzle(client, { schema: { ...authSchema, ...domainSchema } }),
    { databaseWriteIdentity: databaseUrl },
  )
  return { client, db }
}

export type AppDatabase = Awaited<ReturnType<typeof createDatabase>>['db']
export type AppDatabaseTransaction = Parameters<
  Parameters<AppDatabase['transaction']>[0]
>[0]

const databaseWriteQueues = new Map<string, Promise<void>>()

function recordSqliteWriteAttempt(
  outcome: SqliteWriteAttemptOutcome,
  startedAt: number,
) {
  operationalMetrics.recordDuration(
    OPERATIONAL_DURATION_METRIC.SQLITE_WRITE_TRANSACTION,
    { outcome },
    performance.now() - startedAt,
  )
}

/** Replay local database work after a competing SQLite writer releases its lock.
 * Operations must contain database effects only; provider calls stay outside.
 * Connections in this process share an asynchronous writer queue.
 * SQLite's synchronous busy timeout would block the event loop that commits
 * the other connection, so retries yield asynchronously instead.
 */
export async function runDatabaseWriteTransaction<T>(
  database: AppDatabase,
  operation: (transaction: AppDatabaseTransaction) => Promise<T>,
): Promise<T> {
  const identity = database.databaseWriteIdentity
  const preceding = databaseWriteQueues.get(identity) ?? Promise.resolve()
  let releaseWriter!: () => void
  const pending = new Promise<void>((resolveWriter) => {
    releaseWriter = resolveWriter
  })
  databaseWriteQueues.set(identity, pending)
  const queuedAt = performance.now()
  await preceding
  operationalMetrics.recordDuration(
    OPERATIONAL_DURATION_METRIC.SQLITE_WRITER_QUEUE_WAIT,
    {},
    performance.now() - queuedAt,
  )
  try {
    for (let attempt = 0; ; attempt++) {
      const attemptStartedAt = performance.now()
      try {
        const value = await database.transaction(operation)
        recordSqliteWriteAttempt(SQLITE_WRITE_ATTEMPT_OUTCOME.COMMITTED, attemptStartedAt)
        return value
      } catch (error) {
        const cause =
          error instanceof Error && 'cause' in error ? error.cause : error
        const code =
          error instanceof Error && 'code' in error
            ? error.code
            : cause instanceof Error && 'code' in cause
              ? cause.code
              : undefined
        const busyCode: SqliteBusyCode | undefined =
          code === SQLITE_BUSY_CODE.BUSY
            ? SQLITE_BUSY_CODE.BUSY
            : code === SQLITE_BUSY_CODE.LOCKED
              ? SQLITE_BUSY_CODE.LOCKED
              : undefined
        if (busyCode === undefined) {
          recordSqliteWriteAttempt(
            error instanceof DatabaseResultTransactionRollback
              ? SQLITE_WRITE_ATTEMPT_OUTCOME.ROLLED_BACK
              : SQLITE_WRITE_ATTEMPT_OUTCOME.FAILED,
            attemptStartedAt,
          )
          throw error
        }
        recordSqliteWriteAttempt(SQLITE_WRITE_ATTEMPT_OUTCOME.BUSY, attemptStartedAt)
        if (attempt >= 7) throw error
        operationalMetrics.incrementCounter(
          OPERATIONAL_COUNTER_METRIC.SQLITE_BUSY_RETRY,
          { code: busyCode },
        )
        await new Promise((resolveRetry) =>
          setTimeout(resolveRetry, Math.min(10 * 2 ** attempt, 160)),
        )
      }
    }
  } finally {
    releaseWriter()
    if (databaseWriteQueues.get(identity) === pending)
      databaseWriteQueues.delete(identity)
  }
}

/** Thrown only between `runDatabaseResultTransaction` and the transaction it opened. */
class DatabaseResultTransactionRollback extends Error {
  constructor() {
    super('database transaction rolled back for an expected domain failure')
    this.name = 'DatabaseResultTransactionRollback'
  }
}

/**
 * A transaction whose expected failures are Result values. An Err rolls back
 * every write that preceded it, exactly as a thrown exception would, and is
 * then returned unchanged; an Ok commits. A domain command can therefore
 * refuse after it has started writing without leaving half its work behind.
 */
export async function runDatabaseResultTransaction<
  TransactionResult extends Result<unknown, unknown>,
>(
  database: AppDatabase,
  operation: (
    transaction: AppDatabaseTransaction,
  ) => Promise<TransactionResult>,
): Promise<TransactionResult> {
  const rollback = new DatabaseResultTransactionRollback()
  let refusedResult: TransactionResult | undefined
  try {
    return await runDatabaseWriteTransaction(database, async (transaction) => {
      const result = await operation(transaction)
      if (result.isErr()) {
        refusedResult = result
        throw rollback
      }
      return result
    })
  } catch (error) {
    if (error === rollback && refusedResult) return refusedResult
    throw error
  }
}
