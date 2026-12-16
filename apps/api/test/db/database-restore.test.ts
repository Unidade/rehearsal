import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { copyFile, cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { hashPassword } from 'better-auth/crypto'
import { migrate } from 'drizzle-orm/libsql/migrator'
import { onTestFinished, test } from 'vitest'
import { account, user } from '../../src/db/auth.schema'
import { createDatabase } from '../../src/db/database'
import { readDatabaseBackupManifest, runDatabaseBackup } from '../../src/db/database-backup'
import { DATABASE_RESTORE_ERROR_NAME, restoreDatabaseBackup } from '../../src/db/database-restore'
import { computeFileSha256 } from '../../src/db/sqlite-snapshot'
import { startFakeTursoPlatform } from '../helpers/fake-turso-platform'
import { buildRehearsalTestServer } from '../helpers/rehearsal-test-server'

const MIGRATIONS_FOLDER = fileURLToPath(new URL('../../drizzle', import.meta.url))
const INSTRUCTOR_EMAIL = 'restore-instructor@example.test'
const INSTRUCTOR_PASSWORD = 'synthetic-restore-password'

async function createTemporaryDirectory() {
  const directory = await mkdtemp(join(tmpdir(), 'rehearsal-restore-test-'))
  onTestFinished(() => rm(directory, { recursive: true, force: true }))
  return directory
}

function describeRestore(source: Parameters<typeof restoreDatabaseBackup>[0]['source'], outputPath: string) {
  return {
    source,
    outputPath,
    migrationsFolder: MIGRATIONS_FOLDER,
    deadline: AbortSignal.timeout(60_000),
  }
}

async function backUpLocally(databasePath: string, backupDirectory: string) {
  const result = await runDatabaseBackup({
    databasePath,
    backupDirectory,
    retainedLocalSnapshots: 2,
    offSite: null,
    deadline: AbortSignal.timeout(60_000),
  })
  assert.ok(result.isOk(), result.isErr() ? result.error.message : '')
  return result.value
}

async function signInAsInstructor(server: Awaited<ReturnType<typeof buildRehearsalTestServer>>) {
  const signIn = await server.app.inject({
    method: 'POST',
    url: '/api/auth/sign-in/email',
    headers: { host: 'localhost:3001', origin: 'http://localhost:5173' },
    payload: { email: INSTRUCTOR_EMAIL, password: INSTRUCTOR_PASSWORD },
  })
  assert.equal(signIn.statusCode, 200)
  return signIn.headers['set-cookie'] as string | string[]
}

test('a local snapshot restores into a new file the API boots and serves from', async () => {
  const directory = await createTemporaryDirectory()
  const livePath = join(directory, 'live', 'rehearsal.sqlite')
  await mkdir(join(directory, 'live'))
  const live = await buildRehearsalTestServer({ databasePath: livePath })
  const instructorId = randomUUID()
  const now = new Date()
  await live.app.db.insert(user).values({
    id: instructorId,
    name: 'Synthetic Instructor',
    email: INSTRUCTOR_EMAIL,
    emailVerified: true,
    role: 'instructor',
    createdAt: now,
    updatedAt: now,
  })
  await live.app.db.insert(account).values({
    id: randomUUID(),
    accountId: instructorId,
    providerId: 'credential',
    userId: instructorId,
    password: await hashPassword(INSTRUCTOR_PASSWORD),
    createdAt: now,
    updatedAt: now,
  })
  const created = await live.app.inject({
    method: 'POST',
    url: '/api/instructor/scenarios',
    headers: { cookie: await signInAsInstructor(live) },
    payload: {
      name: 'Synthetic restore rehearsal',
      stakeholder: {
        name: 'Ana, operations manager',
        description: 'Responsible for orders and inventory',
        systemPrompt: 'Answer as the operations manager using only the supplied context.',
        firstMessage: 'Olá, podemos começar.',
        avatarAssetVersionId: 'stakeholder-01:v1',
        backgroundAssetVersionId: 'office-executive:v1',
        speechProfileId: 'male-pt-br',
        automaticFeedbackVisible: false,
      },
      activities: [],
    },
  })
  assert.equal(created.statusCode, 201)
  await live.closeRehearsalTestServer()

  const backup = await backUpLocally(livePath, join(directory, 'backups'))
  const outputPath = join(directory, 'restored.sqlite')
  const restored = await restoreDatabaseBackup(
    describeRestore({ kind: 'local-snapshot', snapshotPath: backup.snapshotPath }, outputPath),
  )
  assert.ok(restored.isOk(), restored.isErr() ? restored.error.message : '')
  assert.equal(restored.value.appliedMigrationCount, 0)
  assert.equal(restored.value.restoredMigrationCount, backup.snapshot.migrations.count)
  assert.ok(restored.value.checkedTableCount > 20)
  assert.deepEqual(restored.value.tableRowCounts, backup.snapshot.tableRowCounts)
  assert.equal(await computeFileSha256(backup.snapshotPath), backup.snapshot.sha256, 'the snapshot is unchanged')
  assert.deepEqual(
    (await readdir(directory)).filter((name) => name.startsWith('.restore-')),
    [],
  )

  // The cutover copies the file into the data volume, and the API opens it
  // from another process. A copy gives this process the same separation.
  const cutoverPath = join(directory, 'cutover', 'rehearsal.sqlite')
  await mkdir(join(directory, 'cutover'))
  await copyFile(outputPath, cutoverPath)
  const recovered = await buildRehearsalTestServer({ databasePath: cutoverPath })
  onTestFinished(() => recovered.closeRehearsalTestServer())
  const health = await recovered.app.inject({ method: 'GET', url: '/api/health' })
  assert.equal(health.statusCode, 200)
  const rooms = await recovered.app.inject({
    method: 'GET',
    url: '/api/rooms',
    headers: { cookie: await signInAsInstructor(recovered) },
  })
  assert.equal(rooms.statusCode, 200)
  assert.deepEqual(
    rooms.json().map((room: { id: string; name: string }) => [room.id, room.name]),
    [[created.json().id, 'Synthetic restore rehearsal']],
  )
})

test('an off-site copy restores from its dump with the same rows', async () => {
  const directory = await createTemporaryDirectory()
  const platform = await startFakeTursoPlatform()
  onTestFinished(() => platform.close())
  const livePath = join(directory, 'live', 'rehearsal.sqlite')
  const { client, db } = await createDatabase(livePath)
  await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER })
  await client.execute('CREATE TABLE backup_probe (id INTEGER PRIMARY KEY, note TEXT, payload BLOB)')
  await client.execute("INSERT INTO backup_probe (note, payload) VALUES ('it''s synthetic', X'00ff'), (NULL, NULL)")
  client.close()
  const backup = await runDatabaseBackup({
    databasePath: livePath,
    backupDirectory: join(directory, 'backups'),
    retainedLocalSnapshots: 2,
    offSite: platform.destination(),
    deadline: AbortSignal.timeout(60_000),
  })
  assert.ok(backup.isOk() && backup.value.offSiteCopy)

  const outputPath = join(directory, 'restored-from-turso.sqlite')
  const restored = await restoreDatabaseBackup(
    describeRestore(
      {
        kind: 'turso',
        databaseName: backup.value.offSiteCopy.databaseName,
        destination: platform.destination(),
      },
      outputPath,
    ),
    )
  assert.ok(restored.isOk(), restored.isErr() ? restored.error.message : '')
  assert.deepEqual(restored.value.tableRowCounts, backup.value.snapshot.tableRowCounts)

  const missing = await restoreDatabaseBackup(
    describeRestore(
      { kind: 'turso', databaseName: 'course-notes', destination: platform.destination() },
      join(directory, 'never-written.sqlite'),
    ),
  )
  assert.equal(missing.isErr() && missing.error._tag, DATABASE_RESTORE_ERROR_NAME.SOURCE_UNAVAILABLE)
  assert.equal(existsSync(join(directory, 'never-written.sqlite')), false)
})

test('a backup the image cannot trust or run is refused without writing an output', async () => {
  const directory = await createTemporaryDirectory()
  const livePath = join(directory, 'live', 'rehearsal.sqlite')
  const { client, db } = await createDatabase(livePath)
  await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER })
  client.close()
  const backup = await backUpLocally(livePath, join(directory, 'backups'))

  const existingPath = join(directory, 'existing.sqlite')
  await writeFile(existingPath, 'an earlier restore')
  const overwrite = await restoreDatabaseBackup(
    describeRestore({ kind: 'local-snapshot', snapshotPath: backup.snapshotPath }, existingPath),
  )
  assert.equal(overwrite.isErr() && overwrite.error._tag, DATABASE_RESTORE_ERROR_NAME.OUTPUT_EXISTS)
  assert.equal(await readFile(existingPath, 'utf8'), 'an earlier restore')

  const tamperedDirectory = join(directory, 'tampered')
  await mkdir(tamperedDirectory)
  const tamperedPath = join(tamperedDirectory, backup.snapshot.snapshotFileName)
  const bytes = await readFile(backup.snapshotPath)
  bytes[bytes.length - 1] = bytes.at(-1) === 0 ? 1 : 0
  await writeFile(tamperedPath, bytes)
  await copyFile(backup.snapshotPath.replace('.sqlite', '.json'), tamperedPath.replace('.sqlite', '.json'))
  const tampered = await restoreDatabaseBackup(
    describeRestore({ kind: 'local-snapshot', snapshotPath: tamperedPath }, join(directory, 'from-tampered.sqlite')),
  )
  assert.equal(tampered.isErr() && tampered.error._tag, DATABASE_RESTORE_ERROR_NAME.CHECKSUM_MISMATCH)

  const newerPath = join(directory, 'newer', 'rehearsal.sqlite')
  const newer = await createDatabase(newerPath)
  await migrate(newer.db, { migrationsFolder: MIGRATIONS_FOLDER })
  await newer.client.execute({
    sql: 'INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)',
    args: ['f'.repeat(64), Date.parse('2099-01-01T00:00:00Z')],
  })
  newer.client.close()
  const newerBackup = await backUpLocally(newerPath, join(directory, 'newer-backups'))
  const incompatible = await restoreDatabaseBackup(
    describeRestore({ kind: 'local-snapshot', snapshotPath: newerBackup.snapshotPath }, join(directory, 'from-newer.sqlite')),
  )
  assert.ok(incompatible.isErr() && incompatible.error._tag === DATABASE_RESTORE_ERROR_NAME.MIGRATIONS_INCOMPATIBLE)
  assert.equal(incompatible.error.unknownMigrationCount, 1)

  const absent = await restoreDatabaseBackup(
    describeRestore({ kind: 'local-snapshot', snapshotPath: join(directory, 'absent.sqlite') }, join(directory, 'from-absent.sqlite')),
  )
  assert.equal(absent.isErr() && absent.error._tag, DATABASE_RESTORE_ERROR_NAME.SOURCE_UNAVAILABLE)

  assert.deepEqual(
    (await readdir(directory)).filter((name) => name.endsWith('.sqlite') || name.startsWith('.restore-')),
    ['existing.sqlite'],
  )
  assert.deepEqual(await readDatabaseBackupManifest(backup.snapshotPath), backup.snapshot)
})

test('a backup from an earlier release is brought up to this image by its migrations', async () => {
  const directory = await createTemporaryDirectory()
  const earlierMigrations = join(directory, 'earlier-drizzle')
  await cp(MIGRATIONS_FOLDER, earlierMigrations, { recursive: true })
  const journalPath = join(earlierMigrations, 'meta', '_journal.json')
  const journal = JSON.parse(await readFile(journalPath, 'utf8'))
  journal.entries.pop()
  await writeFile(journalPath, JSON.stringify(journal))

  const livePath = join(directory, 'live', 'rehearsal.sqlite')
  const { client, db } = await createDatabase(livePath)
  await migrate(db, { migrationsFolder: earlierMigrations })
  client.close()
  const backup = await backUpLocally(livePath, join(directory, 'backups'))

  const restored = await restoreDatabaseBackup(
    describeRestore({ kind: 'local-snapshot', snapshotPath: backup.snapshotPath }, join(directory, 'restored.sqlite')),
  )
  assert.ok(restored.isOk(), restored.isErr() ? restored.error.message : '')
  assert.equal(restored.value.restoredMigrationCount, journal.entries.length)
  assert.equal(restored.value.appliedMigrationCount, 1)
  assert.equal(restored.value.tableRowCounts.__drizzle_migrations, journal.entries.length + 1)
})
