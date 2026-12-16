/**
 * The database backup job: a verified local snapshot of the live SQLite file,
 * then optionally a verified off-site copy in Turso. It runs as its own
 * process (`scripts/backup-database.ts`), never inside the API, and never
 * changes the live database. The live database stays the only runtime
 * authority; a backup is only ever read back through an explicit restore.
 */
import { Result, TaggedError } from 'better-result'
import { createClient } from '@libsql/client'
import { mkdir, readdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  computeFileSha256,
  inspectSqliteDatabaseFile,
  removeSqliteDatabaseFile,
  writeSqliteSnapshot,
  type SqliteSnapshotMigrationMetadata,
} from './sqlite-snapshot.js'
import {
  createDatabaseBackupName,
  rotateTursoBackupCopies,
  storeVerifiedTursoBackupCopy,
  type DatabaseBackupLog,
  type TursoBackupDestination,
} from './turso-backup-destination.js'

export const DATABASE_BACKUP_LOCK_FILE_NAME = '.backup.lock'
const DATABASE_BACKUP_PARTIAL_FILE_PREFIX = '.partial-'
const DATABASE_BACKUP_SNAPSHOT_FILE_PATTERN =
  /^(rehearsal-backup-\d{8}-\d{9}-[a-z0-9]{6})\.(sqlite|json)$/

export const DATABASE_BACKUP_ERROR_NAME = {
  ALREADY_RUNNING: 'DatabaseBackupAlreadyRunningError',
  SNAPSHOT_FAILED: 'DatabaseBackupSnapshotFailedError',
  SNAPSHOT_REJECTED: 'DatabaseBackupSnapshotRejectedError',
  OFF_SITE_COPY_FAILED: 'DatabaseBackupOffSiteCopyFailedError',
} as const

export class DatabaseBackupAlreadyRunningError extends TaggedError(
  DATABASE_BACKUP_ERROR_NAME.ALREADY_RUNNING,
)<{ message: string }> {}
export class DatabaseBackupSnapshotFailedError extends TaggedError(
  DATABASE_BACKUP_ERROR_NAME.SNAPSHOT_FAILED,
)<{ message: string }> {}
export class DatabaseBackupSnapshotRejectedError extends TaggedError(
  DATABASE_BACKUP_ERROR_NAME.SNAPSHOT_REJECTED,
)<{ message: string; problems: string[] }> {}
/** The local snapshot is kept; only the off-site copy is missing. */
export class DatabaseBackupOffSiteCopyFailedError extends TaggedError(
  DATABASE_BACKUP_ERROR_NAME.OFF_SITE_COPY_FAILED,
)<{ message: string; snapshotPath: string }> {}

export type DatabaseBackupError =
  | DatabaseBackupAlreadyRunningError
  | DatabaseBackupSnapshotFailedError
  | DatabaseBackupSnapshotRejectedError
  | DatabaseBackupOffSiteCopyFailedError

export interface DatabaseBackupSnapshotManifest {
  snapshotFileName: string
  createdAt: string
  byteSize: number
  sha256: string
  pageSize: number
  autoVacuum: number
  journalMode: string
  migrations: SqliteSnapshotMigrationMetadata
  tableRowCounts: Record<string, number>
}

export interface DatabaseBackupReport {
  snapshotPath: string
  snapshot: DatabaseBackupSnapshotManifest
  offSiteCopy: { databaseName: string } | null
  removedLocalSnapshots: string[]
  removedOffSiteCopies: string[]
  /** Completed steps that left something to clean up by hand. */
  warnings: string[]
}

export interface DatabaseBackupConfiguration {
  databasePath: string
  backupDirectory: string
  retainedLocalSnapshots: number
  offSite: TursoBackupDestination | null
  deadline: AbortSignal
  now?: () => Date
  log?: DatabaseBackupLog
}

const DATABASE_BACKUP_UNKNOWN_FAILURE = 'unknown failure'

/**
 * Hold an exclusive SQLite write lock on a file in the backup directory. The
 * operating system releases it if the process dies, so a crashed run never
 * blocks the next one, and it excludes runs in other containers that mount
 * the same directory.
 */
export async function acquireDatabaseBackupLock(backupDirectory: string) {
  const lock = createClient({
    url: `file:${join(backupDirectory, DATABASE_BACKUP_LOCK_FILE_NAME)}`,
  })
  try {
    const transaction = await lock.transaction('write')
    return Result.ok({
      release: async () => {
        await transaction.rollback().catch(() => {})
        lock.close()
      },
    })
  } catch (error) {
    lock.close()
    if (error instanceof Error && 'code' in error && error.code === 'SQLITE_BUSY')
      return Result.err(
        new DatabaseBackupAlreadyRunningError({
          message: 'another backup run holds the lock',
        }),
      )
    throw error
  }
}

/** Local snapshots with a manifest, newest first. */
export async function listDatabaseBackupSnapshots(backupDirectory: string) {
  const names = await readdir(backupDirectory)
  return names
    .map((name) => DATABASE_BACKUP_SNAPSHOT_FILE_PATTERN.exec(name))
    .filter((match) => match?.[2] === 'json')
    .map((match) => match![1]!)
    .filter((base) => names.includes(`${base}.sqlite`))
    .sort((left, right) => right.localeCompare(left))
}

export async function readDatabaseBackupManifest(snapshotPath: string) {
  return JSON.parse(
    await readFile(snapshotPath.replace(/\.sqlite$/, '.json'), 'utf8'),
  ) as DatabaseBackupSnapshotManifest
}

/**
 * Remove what an interrupted run left behind: partial snapshots, and a
 * snapshot or manifest without its pair. Only runs while holding the lock.
 */
async function removeAbandonedDatabaseBackupFiles(backupDirectory: string) {
  const names = await readdir(backupDirectory)
  const complete = new Set(await listDatabaseBackupSnapshots(backupDirectory))
  for (const name of names) {
    const match = DATABASE_BACKUP_SNAPSHOT_FILE_PATTERN.exec(name)
    if (name.startsWith(DATABASE_BACKUP_PARTIAL_FILE_PREFIX))
      await removeSqliteDatabaseFile(join(backupDirectory, name))
    else if (match && !complete.has(match[1]!))
      await removeSqliteDatabaseFile(join(backupDirectory, name))
  }
}

async function rotateDatabaseBackupSnapshots(
  backupDirectory: string,
  retainedSnapshots: number,
) {
  const removed = (await listDatabaseBackupSnapshots(backupDirectory)).slice(
    retainedSnapshots,
  )
  for (const base of removed) {
    // The manifest goes first: without it the snapshot no longer counts.
    await removeSqliteDatabaseFile(join(backupDirectory, `${base}.json`))
    await removeSqliteDatabaseFile(join(backupDirectory, `${base}.sqlite`))
  }
  return removed
}

async function writeDatabaseBackupSnapshot(
  configuration: DatabaseBackupConfiguration,
  name: string,
  createdAt: Date,
): Promise<
  Result<
    DatabaseBackupSnapshotManifest,
    DatabaseBackupSnapshotFailedError | DatabaseBackupSnapshotRejectedError
  >
> {
  const partialPath = join(
    configuration.backupDirectory,
    `${DATABASE_BACKUP_PARTIAL_FILE_PREFIX}${name}.sqlite`,
  )
  try {
    await writeSqliteSnapshot(configuration.databasePath, partialPath)
    configuration.deadline.throwIfAborted()
    const inspection = await inspectSqliteDatabaseFile(partialPath)
    if (inspection.problems.length > 0 || !inspection.migrations) {
      await removeSqliteDatabaseFile(partialPath)
      return Result.err(
        new DatabaseBackupSnapshotRejectedError({
          message: 'the snapshot failed validation and was discarded',
          problems: inspection.problems,
        }),
      )
    }
    const manifest: DatabaseBackupSnapshotManifest = {
      snapshotFileName: `${name}.sqlite`,
      createdAt: createdAt.toISOString(),
      byteSize: (await stat(partialPath)).size,
      sha256: await computeFileSha256(partialPath),
      pageSize: inspection.pageSize,
      autoVacuum: inspection.autoVacuum,
      journalMode: inspection.journalMode,
      migrations: inspection.migrations,
      tableRowCounts: inspection.tableRowCounts,
    }
    const snapshotPath = join(configuration.backupDirectory, `${name}.sqlite`)
    const manifestPath = join(configuration.backupDirectory, `${name}.json`)
    await rename(partialPath, snapshotPath)
    // The WAL was emptied by the checkpoint; only the main file is the snapshot.
    await removeSqliteDatabaseFile(partialPath)
    // The manifest is written last and atomically: it marks a complete snapshot.
    await writeFile(`${manifestPath}.partial`, `${JSON.stringify(manifest, null, 2)}\n`)
    await rename(`${manifestPath}.partial`, manifestPath)
    return Result.ok(manifest)
  } catch (error) {
    await removeSqliteDatabaseFile(partialPath)
    return Result.err(
      new DatabaseBackupSnapshotFailedError({
        message: error instanceof Error ? error.message : DATABASE_BACKUP_UNKNOWN_FAILURE,
      }),
    )
  }
}

export async function runDatabaseBackup(
  configuration: DatabaseBackupConfiguration,
): Promise<Result<DatabaseBackupReport, DatabaseBackupError>> {
  const now = configuration.now ?? (() => new Date())
  const log = configuration.log ?? (() => {})
  await mkdir(configuration.backupDirectory, { recursive: true })
  const lock = await acquireDatabaseBackupLock(configuration.backupDirectory)
  if (lock.isErr()) return Result.err(lock.error)
  try {
    await removeAbandonedDatabaseBackupFiles(configuration.backupDirectory)
    const createdAt = now()
    const name = createDatabaseBackupName(createdAt)
    const startedAt = performance.now()
    const written = await writeDatabaseBackupSnapshot(configuration, name, createdAt)
    if (written.isErr()) return Result.err(written.error)
    const snapshot = written.value
    const snapshotPath = join(configuration.backupDirectory, snapshot.snapshotFileName)
    log('snapshot-written', {
      snapshot: snapshot.snapshotFileName,
      byteSize: snapshot.byteSize,
      sha256: snapshot.sha256,
      durationMs: Math.round(performance.now() - startedAt),
    })
    const removedLocalSnapshots = await rotateDatabaseBackupSnapshots(
      configuration.backupDirectory,
      configuration.retainedLocalSnapshots,
    )
    if (!configuration.offSite)
      return Result.ok({
        snapshotPath,
        snapshot,
        offSiteCopy: null,
        removedLocalSnapshots,
        removedOffSiteCopies: [],
        warnings: [],
      })

    let offSiteCopy: { databaseName: string }
    try {
      offSiteCopy = await storeVerifiedTursoBackupCopy(
        configuration.offSite,
        { path: snapshotPath, ...snapshot },
        now,
        configuration.deadline,
        log,
      )
    } catch (error) {
      return Result.err(
        new DatabaseBackupOffSiteCopyFailedError({
          message: error instanceof Error ? error.message : DATABASE_BACKUP_UNKNOWN_FAILURE,
          snapshotPath,
        }),
      )
    }
    log('off-site-copy-verified', { databaseName: offSiteCopy.databaseName })
    const warnings: string[] = []
    let removedOffSiteCopies: string[] = []
    try {
      const rotation = await rotateTursoBackupCopies(
        configuration.offSite,
        offSiteCopy.databaseName,
        configuration.deadline,
      )
      removedOffSiteCopies = rotation.removed
      warnings.push(
        ...rotation.failures.map((failure) => `old off-site copy not removed: ${failure}`),
      )
    } catch (error) {
      warnings.push(
        `off-site rotation skipped: ${error instanceof Error ? error.message : DATABASE_BACKUP_UNKNOWN_FAILURE}`,
      )
    }
    return Result.ok({
      snapshotPath,
      snapshot,
      offSiteCopy,
      removedLocalSnapshots,
      removedOffSiteCopies,
      warnings,
    })
  } finally {
    await lock.value.release()
  }
}
