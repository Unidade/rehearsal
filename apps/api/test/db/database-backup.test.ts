import assert from 'node:assert/strict'
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createClient } from '@libsql/client'
import { migrate } from 'drizzle-orm/libsql/migrator'
import { onTestFinished, test } from 'vitest'
import { createDatabase } from '../../src/db/database'
import {
  acquireDatabaseBackupLock,
  DATABASE_BACKUP_ERROR_NAME,
  DATABASE_BACKUP_LOCK_FILE_NAME,
  listDatabaseBackupSnapshots,
  readDatabaseBackupManifest,
  runDatabaseBackup,
  type DatabaseBackupConfiguration,
} from '../../src/db/database-backup'

const API_ROOT = fileURLToPath(new URL('../..', import.meta.url))
const MIGRATIONS_FOLDER = join(API_ROOT, 'drizzle')

async function createTemporaryDirectory() {
  const directory = await mkdtemp(join(tmpdir(), 'rehearsal-backup-test-'))
  onTestFinished(() => rm(directory, { recursive: true, force: true }))
  return directory
}

/** A migrated database with one synthetic table, outside the app's schema. */
async function createSyntheticDatabase(directory: string) {
  const path = join(directory, 'live', 'rehearsal.sqlite')
  const { client, db } = await createDatabase(path)
  await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER })
  await client.execute(
    'CREATE TABLE backup_probe (id INTEGER PRIMARY KEY, sequence INTEGER NOT NULL, part TEXT NOT NULL, filler BLOB)',
  )
  client.close()
  return path
}

function createStepClock() {
  let instant = Date.parse('2026-03-02T10:00:00.000Z')
  return () => new Date((instant += 60_000))
}

function describeBackup(
  databasePath: string,
  backupDirectory: string,
  overrides: Partial<DatabaseBackupConfiguration> = {},
): DatabaseBackupConfiguration {
  return {
    databasePath,
    backupDirectory,
    retainedLocalSnapshots: 2,
    offSite: null,
    deadline: AbortSignal.timeout(60_000),
    now: createStepClock(),
    ...overrides,
  }
}

function spawnNodeModule(source: string, argument: string) {
  const child = spawn(process.execPath, ['--input-type=module', '-e', source, argument], {
    cwd: API_ROOT,
  })
  onTestFinished(() => {
    if (child.exitCode === null) child.kill('SIGKILL')
  })
  return child
}

function waitForOutput(child: ChildProcessWithoutNullStreams, pattern: RegExp) {
  return new Promise<RegExpMatchArray>((resolve, reject) => {
    let output = ''
    child.stdout.on('data', (chunk: Buffer) => {
      output += chunk.toString()
      const match = pattern.exec(output)
      if (match) resolve(match)
    })
    child.once('exit', (code) => reject(new Error(`child exited with ${code}: ${output}`)))
  })
}

/** Each transaction writes a pair of rows; a consistent copy never splits one. */
const CONTINUOUS_WRITER_SOURCE = `
import { createClient } from '@libsql/client'
const client = createClient({ url: 'file:' + process.argv.at(-1), timeout: 5000 })
let stopped = false
process.stdin.on('end', () => { stopped = true }).resume()
let sequence = 0
while (!stopped) {
  sequence += 1
  const transaction = await client.transaction('write')
  await transaction.execute({
    sql: "INSERT INTO backup_probe (sequence, part) VALUES (?, 'first'), (?, 'second')",
    args: [sequence, sequence],
  })
  await transaction.commit()
  if (sequence === 50) console.log('ready')
  await new Promise((resolve) => setTimeout(resolve, 1))
}
console.log('last ' + sequence)
`

test('a snapshot is consistent and standalone while another process keeps writing', async () => {
  const directory = await createTemporaryDirectory()
  const databasePath = await createSyntheticDatabase(directory)
  const filler = createClient({ url: `file:${databasePath}` })
  // About 16 MB, so copying takes long enough to overlap the writer.
  await filler.execute(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 4000)
    INSERT INTO backup_probe (sequence, part, filler) SELECT 0, 'filler', randomblob(4000) FROM n`)
  filler.close()

  const writer = spawnNodeModule(CONTINUOUS_WRITER_SOURCE, databasePath)
  await waitForOutput(writer, /ready/)
  const backupDirectory = join(directory, 'backups')
  const result = await runDatabaseBackup(describeBackup(databasePath, backupDirectory))
  const last = waitForOutput(writer, /last (\d+)/)
  writer.stdin.end()
  const lastSequence = Number((await last)[1])
  assert.ok(result.isOk(), result.isErr() ? result.error.message : '')

  const { snapshotPath, snapshot } = result.value
  const header = await readFile(snapshotPath)
  assert.equal(header.subarray(0, 16).toString('latin1'), 'SQLite format 3\0')
  assert.equal(header.readUInt16BE(16), 4096)
  assert.deepEqual([header[18], header[19]], [2, 2], 'WAL mode')
  assert.equal(snapshot.sha256, createHash('sha256').update(header).digest('hex'))
  assert.equal(snapshot.byteSize, header.length)
  assert.equal(snapshot.migrations.count > 0, true)
  assert.deepEqual(
    (await readdir(backupDirectory)).sort(),
    [DATABASE_BACKUP_LOCK_FILE_NAME, snapshot.snapshotFileName, snapshot.snapshotFileName.replace('.sqlite', '.json')].sort(),
    'no sidecars or partial files remain',
  )
  assert.deepEqual(await readDatabaseBackupManifest(snapshotPath), snapshot)

  const copyPath = join(directory, 'inspected.sqlite')
  await copyFile(snapshotPath, copyPath)
  const copy = createClient({ url: `file:${copyPath}` })
  const pairs = await copy.execute(
    "SELECT sequence, count(*) AS rows FROM backup_probe WHERE part != 'filler' GROUP BY sequence ORDER BY sequence",
  )
  copy.close()
  const sequences = pairs.rows.map((row) => Number(row.sequence))
  assert.ok(sequences.length >= 50, 'the copy includes writes made before it started')
  assert.ok(lastSequence > sequences.length, 'the writer kept committing after the copy began')
  assert.deepEqual(sequences, sequences.map((_, index) => index + 1), 'no transaction is missing')
  assert.ok(pairs.rows.every((row) => Number(row.rows) === 2), 'no transaction is split')
  assert.equal(snapshot.tableRowCounts.backup_probe, 4_000 + sequences.length * 2)
})

test('local retention keeps the newest snapshots and clears what an interrupted run left', async () => {
  const directory = await createTemporaryDirectory()
  const databasePath = await createSyntheticDatabase(directory)
  const backupDirectory = join(directory, 'backups')
  await mkdir(backupDirectory)
  const abandoned = [
    '.partial-rehearsal-backup-20260101-000000000-aaaaaa.sqlite',
    '.partial-rehearsal-backup-20260101-000000000-aaaaaa.sqlite-wal',
    'rehearsal-backup-20260101-000000000-bbbbbb.sqlite',
  ]
  for (const name of abandoned) await writeFile(join(backupDirectory, name), 'partial')
  await writeFile(join(backupDirectory, 'restored-by-an-operator.sqlite'), 'kept')

  const now = createStepClock()
  const runs = []
  for (let run = 0; run < 3; run++) {
    const result = await runDatabaseBackup(describeBackup(databasePath, backupDirectory, { now }))
    assert.ok(result.isOk())
    runs.push(result.value)
  }
  assert.deepEqual(runs[2]?.removedLocalSnapshots, [runs[0]?.snapshot.snapshotFileName.replace('.sqlite', '')])
  assert.deepEqual(await listDatabaseBackupSnapshots(backupDirectory), [
    runs[2]?.snapshot.snapshotFileName.replace('.sqlite', ''),
    runs[1]?.snapshot.snapshotFileName.replace('.sqlite', ''),
  ])
  for (const name of abandoned) assert.equal(existsSync(join(backupDirectory, name)), false)
  assert.equal(existsSync(join(backupDirectory, 'restored-by-an-operator.sqlite')), true)
})

test('a run never overlaps another, and a crashed holder releases the lock', async () => {
  const directory = await createTemporaryDirectory()
  const databasePath = await createSyntheticDatabase(directory)
  const backupDirectory = join(directory, 'backups')
  await mkdir(backupDirectory)

  const held = await acquireDatabaseBackupLock(backupDirectory)
  assert.ok(held.isOk())
  const overlapping = await runDatabaseBackup(describeBackup(databasePath, backupDirectory))
  assert.equal(overlapping.isErr() && overlapping.error._tag, DATABASE_BACKUP_ERROR_NAME.ALREADY_RUNNING)
  await held.value.release()

  const holder = spawnNodeModule(
    `import { createClient } from '@libsql/client'
     const lock = createClient({ url: 'file:' + process.argv.at(-1) })
     await lock.transaction('write')
     console.log('locked')
     setInterval(() => {}, 1000)`,
    join(backupDirectory, DATABASE_BACKUP_LOCK_FILE_NAME),
  )
  await waitForOutput(holder, /locked/)
  const blocked = await runDatabaseBackup(describeBackup(databasePath, backupDirectory))
  assert.equal(blocked.isErr() && blocked.error._tag, DATABASE_BACKUP_ERROR_NAME.ALREADY_RUNNING)
  assert.deepEqual(await listDatabaseBackupSnapshots(backupDirectory), [])
  const exited = new Promise((resolve) => holder.once('exit', resolve))
  holder.kill('SIGKILL')
  await exited
  const resumed = await runDatabaseBackup(describeBackup(databasePath, backupDirectory))
  assert.ok(resumed.isOk(), 'the operating system released the lock of the killed process')
})

test('a missing or invalid database never replaces a good snapshot', async () => {
  const directory = await createTemporaryDirectory()
  const databasePath = await createSyntheticDatabase(directory)
  const backupDirectory = join(directory, 'backups')
  const now = createStepClock()
  const good = await runDatabaseBackup(describeBackup(databasePath, backupDirectory, { now }))
  assert.ok(good.isOk())
  const goodSnapshots = await listDatabaseBackupSnapshots(backupDirectory)

  const missingPath = join(directory, 'missing.sqlite')
  const missing = await runDatabaseBackup(describeBackup(missingPath, backupDirectory, { now }))
  assert.equal(missing.isErr() && missing.error._tag, DATABASE_BACKUP_ERROR_NAME.SNAPSHOT_FAILED)
  assert.equal(existsSync(missingPath), false, 'no empty database was created')

  const orphanPath = join(directory, 'orphan', 'rehearsal.sqlite')
  const { client: orphan, db } = await createDatabase(orphanPath)
  await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER })
  await orphan.execute('PRAGMA foreign_keys = OFF')
  await orphan.execute('CREATE TABLE probe_parent (id INTEGER PRIMARY KEY)')
  await orphan.execute('CREATE TABLE probe_child (parent_id INTEGER REFERENCES probe_parent (id))')
  await orphan.execute('INSERT INTO probe_child (parent_id) VALUES (42)')
  orphan.close()
  const rejected = await runDatabaseBackup(describeBackup(orphanPath, backupDirectory, { now }))
  assert.ok(rejected.isErr() && rejected.error._tag === DATABASE_BACKUP_ERROR_NAME.SNAPSHOT_REJECTED)
  assert.match(rejected.error.problems.join('\n'), /foreign_key_check reported 1 violation/)

  const unmigratedPath = join(directory, 'unmigrated', 'rehearsal.sqlite')
  const { client: unmigrated } = await createDatabase(unmigratedPath)
  await unmigrated.execute('CREATE TABLE probe (id INTEGER PRIMARY KEY)')
  unmigrated.close()
  const unversioned = await runDatabaseBackup(describeBackup(unmigratedPath, backupDirectory, { now }))
  assert.ok(unversioned.isErr() && unversioned.error._tag === DATABASE_BACKUP_ERROR_NAME.SNAPSHOT_REJECTED)
  assert.deepEqual(unversioned.error.problems, ['the database carries no migration metadata'])

  assert.deepEqual(await listDatabaseBackupSnapshots(backupDirectory), goodSnapshots)
  assert.deepEqual(
    (await readdir(backupDirectory)).filter((name) => name.startsWith('.partial-')),
    [],
  )
})
