/**
 * Measures how a backup run affects the API's SQLite writes. A synthetic
 * database of the given size receives one short write transaction per interval
 * through the API's write path: first alone, then while the backup command
 * runs as a separate process, as it does in production. Everything lives in
 * a temporary directory that is removed afterwards.
 *
 *   pnpm --filter @rehearsal/api db:backup:measure --size-mb 200
 */
import { spawn } from 'node:child_process'
import { existsSync, statSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import { sql } from 'drizzle-orm'
import { migrate } from 'drizzle-orm/libsql/migrator'
import { createDatabase, runDatabaseWriteTransaction } from '#db/database'

const { values } = parseArgs({
  options: {
    'size-mb': { type: 'string', default: '200' },
    'interval-ms': { type: 'string', default: '20' },
    'baseline-seconds': { type: 'string', default: '10' },
  },
})
const sizeMegabytes = Number(values['size-mb'])
const intervalMs = Number(values['interval-ms'])

function percentile(sorted: number[], fraction: number) {
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * fraction))] ?? 0
}

function summarize(phase: string, latencies: number[]) {
  const sorted = [...latencies].sort((left, right) => left - right)
  return {
    phase,
    writes: sorted.length,
    p50Ms: percentile(sorted, 0.5).toFixed(2),
    p95Ms: percentile(sorted, 0.95).toFixed(2),
    p99Ms: percentile(sorted, 0.99).toFixed(2),
    maxMs: (sorted.at(-1) ?? 0).toFixed(2),
  }
}

const directory = await mkdtemp(join(tmpdir(), 'rehearsal-snapshot-latency-'))
const databasePath = join(directory, 'rehearsal.sqlite')
try {
  const { client, db } = await createDatabase(databasePath)
  await migrate(db, { migrationsFolder: join(import.meta.dirname, '..', 'drizzle') })
  await client.execute(
    'CREATE TABLE snapshot_latency_probe (id INTEGER PRIMARY KEY, payload BLOB NOT NULL)',
  )
  const fillBatches = Math.ceil((sizeMegabytes * 1024) / 4 / 1_000)
  for (let batch = 0; batch < fillBatches; batch++)
    await client.execute(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 1000)
      INSERT INTO snapshot_latency_probe (payload) SELECT randomblob(4000) FROM n`)
  await client.execute('PRAGMA wal_checkpoint(TRUNCATE)')
  const databaseBytes = statSync(databasePath).size

  let walPeakBytes = 0
  async function measureWrites(keepGoing: () => boolean) {
    const latencies: number[] = []
    while (keepGoing()) {
      const startedAt = performance.now()
      await runDatabaseWriteTransaction(db, (transaction) =>
        transaction.run(
          sql`INSERT INTO snapshot_latency_probe (payload) VALUES (randomblob(512))`,
        ),
      )
      latencies.push(performance.now() - startedAt)
      const wal = `${databasePath}-wal`
      if (existsSync(wal)) walPeakBytes = Math.max(walPeakBytes, statSync(wal).size)
      await delay(intervalMs)
    }
    return latencies
  }

  const baselineEnds = performance.now() + Number(values['baseline-seconds']) * 1_000
  const baseline = await measureWrites(() => performance.now() < baselineEnds)
  const baselineWalPeakBytes = walPeakBytes
  walPeakBytes = 0

  const backupStartedAt = performance.now()
  let backupExit: number | null | undefined
  const backup = spawn(
    process.execPath,
    ['--import', 'tsx', '--conditions=development', 'scripts/backup-database.ts'],
    {
      cwd: join(import.meta.dirname, '..'),
      env: {
        ...process.env,
        DATABASE_PATH: databasePath,
        REHEARSAL_BACKUP_DIRECTORY: join(directory, 'backups'),
        REHEARSAL_BACKUP_TURSO_API_TOKEN: '',
        REHEARSAL_BACKUP_TURSO_ORGANIZATION: '',
        REHEARSAL_BACKUP_TURSO_GROUP: '',
      },
      stdio: ['ignore', 'ignore', 'inherit'],
    },
  )
  backup.on('exit', (code) => {
    backupExit = code
  })
  const during = await measureWrites(() => backupExit === undefined)
  const backupMs = performance.now() - backupStartedAt
  client.close()

  console.table([summarize('baseline', baseline), summarize('during backup', during)])
  console.log(
    JSON.stringify({
      databaseMegabytes: (databaseBytes / 1_048_576).toFixed(1),
      backupSeconds: (backupMs / 1_000).toFixed(2),
      backupExitCode: backupExit,
      walPeakMegabytesBaseline: (baselineWalPeakBytes / 1_048_576).toFixed(2),
      walPeakMegabytesDuringBackup: (walPeakBytes / 1_048_576).toFixed(2),
    }),
  )
} finally {
  await rm(directory, { recursive: true, force: true })
}
