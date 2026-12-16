/**
 * Consistent, standalone copies of the Rehearsal SQLite database.
 *
 * VACUUM INTO writes the copy from a single read transaction
 * (https://sqlite.org/lang_vacuum.html#vacuuminto), so it is transactionally
 * consistent. In WAL mode a reader never blocks the writer
 * (https://sqlite.org/wal.html), so the running API keeps committing while the
 * copy is written. @libsql/client does not expose the Online Backup API.
 */
import { createClient, type Client } from '@libsql/client'
import { createHash } from 'node:crypto'
import { createReadStream, existsSync } from 'node:fs'
import { rm } from 'node:fs/promises'

const SQLITE_SNAPSHOT_SIDECAR_SUFFIXES = ['-wal', '-shm', '-journal'] as const

export const SQLITE_SNAPSHOT_MIGRATION_TABLE = '__drizzle_migrations'

export interface SqliteSnapshotMigrationMetadata {
  count: number
  latestHash: string | null
  latestCreatedAt: number | null
}

export interface SqliteDatabaseInspection {
  pageSize: number
  autoVacuum: number
  journalMode: string
  migrations: SqliteSnapshotMigrationMetadata | null
  tableRowCounts: Record<string, number>
  /** Empty when the database is intact and carries migration metadata. */
  problems: string[]
}

export function quoteSqliteIdentifier(name: string): string {
  return `"${name.replaceAll('"', '""')}"`
}

/** Statements that describe a snapshot, shared with remote verification. */
export const SQLITE_SNAPSHOT_DESCRIPTION_SQL = {
  migrationCount: `SELECT count(*) AS count FROM ${SQLITE_SNAPSHOT_MIGRATION_TABLE}`,
  latestMigration: `SELECT hash, created_at FROM ${SQLITE_SNAPSHOT_MIGRATION_TABLE} ORDER BY created_at DESC LIMIT 1`,
  tableNames:
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY name",
  tableRowCount: (table: string) =>
    `SELECT count(*) AS count FROM ${quoteSqliteIdentifier(table)}`,
} as const

export function openSqliteDatabaseFile(path: string): Client {
  return createClient({ url: `file:${path}` })
}

/**
 * Move every committed page into the main file and empty the WAL, so the main
 * file stands alone. libsql releases a closed connection only once its
 * statements are garbage collected, so nothing may rely on `close()` to do it.
 */
export async function checkpointSqliteDatabase(client: Client) {
  const busy = (await client.execute('PRAGMA wal_checkpoint(TRUNCATE)')).rows[0]?.[0]
  if (Number(busy) !== 0)
    throw new Error('the SQLite file could not be fully checkpointed')
}

export async function removeSqliteDatabaseFile(path: string) {
  await Promise.all(
    ['', ...SQLITE_SNAPSHOT_SIDECAR_SUFFIXES].map((suffix) =>
      rm(`${path}${suffix}`, { force: true }),
    ),
  )
}

/**
 * Write a standalone copy of `sourcePath` to the new file `targetPath`.
 * The copy is converted to WAL mode, which Turso requires of an uploaded
 * file, and is fully checkpointed before it is released.
 */
export async function writeSqliteSnapshot(
  sourcePath: string,
  targetPath: string,
) {
  // Opening a missing path would create an empty database.
  if (!existsSync(sourcePath)) throw new Error('the source database does not exist')
  if (existsSync(targetPath)) throw new Error('the snapshot target already exists')
  const source = openSqliteDatabaseFile(sourcePath)
  try {
    await source.execute({ sql: 'VACUUM INTO ?', args: [targetPath] })
  } finally {
    source.close()
  }
  const copy = openSqliteDatabaseFile(targetPath)
  try {
    const mode = await copy.execute('PRAGMA journal_mode = WAL')
    if (String(mode.rows[0]?.[0]).toLowerCase() !== 'wal')
      throw new Error('the snapshot could not be converted to WAL mode')
    await checkpointSqliteDatabase(copy)
  } finally {
    copy.close()
  }
}

async function readSingleValue(client: Client, sql: string) {
  return (await client.execute(sql)).rows[0]?.[0]
}

export async function describeSqliteMigrationMetadata(
  client: Client,
): Promise<SqliteSnapshotMigrationMetadata | null> {
  const table = await client.execute({
    sql: "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?",
    args: [SQLITE_SNAPSHOT_MIGRATION_TABLE],
  })
  if (table.rows.length === 0) return null
  const count = Number(
    await readSingleValue(client, SQLITE_SNAPSHOT_DESCRIPTION_SQL.migrationCount),
  )
  const latest = (
    await client.execute(SQLITE_SNAPSHOT_DESCRIPTION_SQL.latestMigration)
  ).rows[0]
  return {
    count,
    latestHash: latest ? String(latest.hash) : null,
    latestCreatedAt: latest ? Number(latest.created_at) : null,
  }
}

export async function countSqliteTableRows(client: Client) {
  const tables = await client.execute(SQLITE_SNAPSHOT_DESCRIPTION_SQL.tableNames)
  const counts: Record<string, number> = {}
  for (const row of tables.rows) {
    const table = String(row.name)
    counts[table] = Number(
      await readSingleValue(
        client,
        SQLITE_SNAPSHOT_DESCRIPTION_SQL.tableRowCount(table),
      ),
    )
  }
  return counts
}

/**
 * Check integrity, foreign keys and migration metadata, and describe the
 * file. Reading never changes the database or appends to its WAL.
 */
export async function inspectSqliteDatabase(
  client: Client,
): Promise<SqliteDatabaseInspection> {
  const problems: string[] = []
  const integrity = (await client.execute('PRAGMA integrity_check')).rows.map(
    (row) => String(row[0]),
  )
  if (integrity.length !== 1 || integrity[0] !== 'ok')
    problems.push(
      `integrity_check reported ${integrity.length} problem(s): ${integrity.slice(0, 3).join('; ')}`,
    )
  const violations = (await client.execute('PRAGMA foreign_key_check')).rows
  if (violations.length > 0)
    problems.push(
      `foreign_key_check reported ${violations.length} violation(s) in ${[
        ...new Set(violations.map((row) => String(row[0]))),
      ].join(', ')}`,
    )
  const migrations = await describeSqliteMigrationMetadata(client)
  if (!migrations || migrations.count === 0)
    problems.push('the database carries no migration metadata')
  return {
    pageSize: Number(await readSingleValue(client, 'PRAGMA page_size')),
    autoVacuum: Number(await readSingleValue(client, 'PRAGMA auto_vacuum')),
    journalMode: String(
      await readSingleValue(client, 'PRAGMA journal_mode'),
    ).toLowerCase(),
    migrations,
    tableRowCounts: await countSqliteTableRows(client),
    problems,
  }
}

export async function inspectSqliteDatabaseFile(path: string) {
  const client = openSqliteDatabaseFile(path)
  try {
    return await inspectSqliteDatabase(client)
  } finally {
    client.close()
  }
}

export async function computeFileSha256(path: string) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  return hash.digest('hex')
}
