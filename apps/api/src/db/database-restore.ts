/**
 * Rebuilds a database from a backup into a new file and proves it usable by
 * this image. It never touches the live database: putting the restored file in
 * place is a separate, explicit operator step (docs/deployment.md).
 */
import { Result, TaggedError } from 'better-result'
import { is } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/libsql'
import { migrate } from 'drizzle-orm/libsql/migrator'
import { readMigrationFiles } from 'drizzle-orm/migrator'
import { SQLiteTable } from 'drizzle-orm/sqlite-core'
import { randomBytes } from 'node:crypto'
import { copyFile, constants as fileSystemConstants, link } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import * as authSchema from './auth.schema.js'
import { readDatabaseBackupManifest } from './database-backup.js'
import * as domainSchema from './domain.schema.js'
import {
  computeFileSha256,
  inspectSqliteDatabase,
  openSqliteDatabaseFile,
  checkpointSqliteDatabase,
  removeSqliteDatabaseFile,
  SQLITE_SNAPSHOT_MIGRATION_TABLE,
} from './sqlite-snapshot.js'
import {
  downloadTursoBackupCopyDump,
  type TursoBackupDestination,
} from './turso-backup-destination.js'

export const DATABASE_RESTORE_ERROR_NAME = {
  OUTPUT_EXISTS: 'DatabaseRestoreOutputExistsError',
  SOURCE_UNAVAILABLE: 'DatabaseRestoreSourceUnavailableError',
  CHECKSUM_MISMATCH: 'DatabaseRestoreChecksumMismatchError',
  VALIDATION_FAILED: 'DatabaseRestoreValidationFailedError',
  MIGRATIONS_INCOMPATIBLE: 'DatabaseRestoreMigrationsIncompatibleError',
} as const

export class DatabaseRestoreOutputExistsError extends TaggedError(
  DATABASE_RESTORE_ERROR_NAME.OUTPUT_EXISTS,
)<{ message: string }> {}
export class DatabaseRestoreSourceUnavailableError extends TaggedError(
  DATABASE_RESTORE_ERROR_NAME.SOURCE_UNAVAILABLE,
)<{ message: string }> {}
export class DatabaseRestoreChecksumMismatchError extends TaggedError(
  DATABASE_RESTORE_ERROR_NAME.CHECKSUM_MISMATCH,
)<{ message: string }> {}
export class DatabaseRestoreValidationFailedError extends TaggedError(
  DATABASE_RESTORE_ERROR_NAME.VALIDATION_FAILED,
)<{ message: string; problems: string[] }> {}
/** The backup was written by a release this image does not know. */
export class DatabaseRestoreMigrationsIncompatibleError extends TaggedError(
  DATABASE_RESTORE_ERROR_NAME.MIGRATIONS_INCOMPATIBLE,
)<{ message: string; unknownMigrationCount: number }> {}

export type DatabaseRestoreError =
  | DatabaseRestoreOutputExistsError
  | DatabaseRestoreSourceUnavailableError
  | DatabaseRestoreChecksumMismatchError
  | DatabaseRestoreValidationFailedError
  | DatabaseRestoreMigrationsIncompatibleError

export type DatabaseRestoreSource =
  | { kind: 'local-snapshot'; snapshotPath: string }
  | {
      kind: 'turso'
      databaseName: string
      destination: TursoBackupDestination
    }

export interface DatabaseRestoreReport {
  outputPath: string
  restoredMigrationCount: number
  appliedMigrationCount: number
  checkedTableCount: number
  tableRowCounts: Record<string, number>
}

export interface DatabaseRestoreConfiguration {
  source: DatabaseRestoreSource
  outputPath: string
  migrationsFolder: string
  deadline: AbortSignal
}

const DATABASE_RESTORE_UNKNOWN_FAILURE = 'unknown failure'

const DATABASE_RESTORE_SCHEMA_TABLES = Object.values({
  ...authSchema,
  ...domainSchema,
}).filter((value) => is(value, SQLiteTable))

async function loadDatabaseRestoreSource(
  source: DatabaseRestoreSource,
  partialPath: string,
  deadline: AbortSignal,
): Promise<
  Result<void, DatabaseRestoreSourceUnavailableError | DatabaseRestoreChecksumMismatchError>
> {
  if (source.kind === 'local-snapshot') {
    if (!existsSync(source.snapshotPath))
      return Result.err(
        new DatabaseRestoreSourceUnavailableError({
          message: 'the snapshot file does not exist',
        }),
      )
    // Work on a copy, so the snapshot keeps its checksum and stays reusable.
    await copyFile(source.snapshotPath, partialPath, fileSystemConstants.COPYFILE_EXCL)
    const manifest = await readDatabaseBackupManifest(source.snapshotPath).catch(
      () => null,
    )
    if (!manifest)
      return Result.err(
        new DatabaseRestoreSourceUnavailableError({
          message: 'the snapshot has no readable manifest beside it',
        }),
      )
    if ((await computeFileSha256(partialPath)) !== manifest.sha256)
      return Result.err(
        new DatabaseRestoreChecksumMismatchError({
          message: 'the snapshot does not match the checksum in its manifest',
        }),
      )
    return Result.ok()
  }
  let dump: string
  try {
    dump = await downloadTursoBackupCopyDump(
      source.destination,
      source.databaseName,
      deadline,
    )
  } catch (error) {
    return Result.err(
      new DatabaseRestoreSourceUnavailableError({
        message: error instanceof Error ? error.message : DATABASE_RESTORE_UNKNOWN_FAILURE,
      }),
    )
  }
  const client = openSqliteDatabaseFile(partialPath)
  try {
    await client.executeMultiple(dump)
  } finally {
    client.close()
  }
  return Result.ok()
}

async function validateRestoredDatabase(
  partialPath: string,
  migrationsFolder: string,
): Promise<
  Result<
    Omit<DatabaseRestoreReport, 'outputPath'>,
    DatabaseRestoreValidationFailedError | DatabaseRestoreMigrationsIncompatibleError
  >
> {
  const client = openSqliteDatabaseFile(partialPath)
  try {
    const before = await inspectSqliteDatabase(client)
    if (before.problems.length > 0)
      return Result.err(
        new DatabaseRestoreValidationFailedError({
          message: 'the restored database failed validation',
          problems: before.problems,
        }),
      )
    // Drizzle records each applied migration's file hash and journal time,
    // and applies every migration newer than the latest recorded one.
    const known = readMigrationFiles({ migrationsFolder })
    const restored = (
      await client.execute(
        `SELECT hash, created_at FROM ${SQLITE_SNAPSHOT_MIGRATION_TABLE}`,
      )
    ).rows.map((row) => ({ hash: String(row.hash), createdAt: Number(row.created_at) }))
    const unknown = restored.filter(
      (migration) =>
        !known.some(
          (candidate) =>
            candidate.folderMillis === migration.createdAt &&
            candidate.hash === migration.hash,
        ),
    )
    if (unknown.length > 0)
      return Result.err(
        new DatabaseRestoreMigrationsIncompatibleError({
          message:
            'the backup records migrations this image does not ship; restore with the release that wrote it or a newer one',
          unknownMigrationCount: unknown.length,
        }),
      )
    const latestRestored = Math.max(...restored.map((migration) => migration.createdAt))
    const pending = known.filter((migration) => migration.folderMillis > latestRestored)
    await client.execute('PRAGMA foreign_keys = ON')
    const database = drizzle(client)
    await migrate(database, { migrationsFolder })
    const after = await inspectSqliteDatabase(client)
    if (after.problems.length > 0)
      return Result.err(
        new DatabaseRestoreValidationFailedError({
          message: 'the restored database failed validation after migration',
          problems: after.problems,
        }),
      )
    // Selecting every column of every table proves the schema this image
    // reads is present.
    for (const table of DATABASE_RESTORE_SCHEMA_TABLES)
      await database.select().from(table).limit(1).all()
    await checkpointSqliteDatabase(client)
    return Result.ok({
      restoredMigrationCount: restored.length,
      appliedMigrationCount: pending.length,
      checkedTableCount: DATABASE_RESTORE_SCHEMA_TABLES.length,
      tableRowCounts: after.tableRowCounts,
    })
  } finally {
    client.close()
  }
}

export async function restoreDatabaseBackup(
  configuration: DatabaseRestoreConfiguration,
): Promise<Result<DatabaseRestoreReport, DatabaseRestoreError>> {
  const { outputPath } = configuration
  if (['', '-wal', '-shm', '-journal'].some((suffix) => existsSync(`${outputPath}${suffix}`)))
    return Result.err(
      new DatabaseRestoreOutputExistsError({
        message: 'the output path already exists; restore into a new file',
      }),
    )
  const partialPath = join(
    dirname(outputPath),
    `.restore-${randomBytes(6).toString('hex')}.sqlite`,
  )
  try {
    const loaded = await loadDatabaseRestoreSource(
      configuration.source,
      partialPath,
      configuration.deadline,
    )
    if (loaded.isErr()) return Result.err(loaded.error)
    const validated = await validateRestoredDatabase(
      partialPath,
      configuration.migrationsFolder,
    )
    if (validated.isErr()) return Result.err(validated.error)
    // A hard link never replaces a file created at the output path meanwhile.
    await link(partialPath, outputPath)
    return Result.ok({ outputPath, ...validated.value })
  } catch (error) {
    return Result.err(
      new DatabaseRestoreValidationFailedError({
        message: 'the backup could not be restored',
        problems: [error instanceof Error ? error.message : DATABASE_RESTORE_UNKNOWN_FAILURE],
      }),
    )
  } finally {
    await removeSqliteDatabaseFile(partialPath)
  }
}
