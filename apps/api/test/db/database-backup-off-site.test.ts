import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createClient } from '@libsql/client'
import { drizzle } from 'drizzle-orm/libsql'
import { migrate } from 'drizzle-orm/libsql/migrator'
import { onTestFinished, test } from 'vitest'
import { createDatabase } from '../../src/db/database'
import {
  DATABASE_BACKUP_ERROR_NAME,
  listDatabaseBackupSnapshots,
  runDatabaseBackup,
  type DatabaseBackupConfiguration,
} from '../../src/db/database-backup'
import type { TursoBackupDestination } from '../../src/db/turso-backup-destination'
import {
  FAKE_TURSO_BACKUP_GROUP,
  FAKE_TURSO_OTHER_GROUP,
  startFakeTursoPlatform,
} from '../helpers/fake-turso-platform'

const MIGRATIONS_FOLDER = fileURLToPath(new URL('../../drizzle', import.meta.url))

async function prepareOffSiteBackup() {
  const directory = await mkdtemp(join(tmpdir(), 'rehearsal-off-site-test-'))
  const platform = await startFakeTursoPlatform()
  onTestFinished(async () => {
    await platform.close()
    await rm(directory, { recursive: true, force: true })
  })
  const databasePath = join(directory, 'live', 'rehearsal.sqlite')
  const { client, db } = await createDatabase(databasePath)
  await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER })
  await client.execute('CREATE TABLE backup_probe (id INTEGER PRIMARY KEY, note TEXT NOT NULL)')
  await client.execute("INSERT INTO backup_probe (note) VALUES ('synthetic'), ('rows')")
  client.close()
  let instant = Date.parse('2026-03-02T10:00:00.000Z')
  const now = () => new Date((instant += 60_000))
  function backUp(
    destination: TursoBackupDestination = platform.destination(),
    sourcePath = databasePath,
  ) {
    const configuration: DatabaseBackupConfiguration = {
      databasePath: sourcePath,
      backupDirectory: join(directory, 'backups'),
      retainedLocalSnapshots: 2,
      offSite: destination,
      deadline: AbortSignal.timeout(60_000),
      now,
    }
    return runDatabaseBackup(configuration)
  }
  function backupCopies() {
    return [...platform.databases.values()]
      .filter((database) => database.group === FAKE_TURSO_BACKUP_GROUP)
      .map((database) => database.name)
      .filter((name) => name.startsWith('rehearsal-backup-'))
      .sort()
  }
  return { directory, platform, databasePath, backUp, backupCopies }
}

test('each run stores a verified copy and keeps only the newest copies it owns', async () => {
  const { platform, backUp, backupCopies } = await prepareOffSiteBackup()
  platform.addDatabase('rehearsal-backup-20250101-000000000-zzzzzz', FAKE_TURSO_OTHER_GROUP)
  platform.addDatabase('course-notes', FAKE_TURSO_BACKUP_GROUP)

  const verified: string[] = []
  for (let run = 0; run < 4; run++) {
    const result = await backUp()
    assert.ok(result.isOk(), result.isErr() ? result.error.message : '')
    assert.deepEqual(result.value.warnings, [])
    verified.push(result.value.offSiteCopy!.databaseName)
    const uploaded = await platform.readUploadedFile(result.value.offSiteCopy!.databaseName)
    assert.deepEqual(uploaded, await readFile(result.value.snapshotPath), 'the exact snapshot was uploaded')
  }
  assert.deepEqual(backupCopies(), verified.slice(1))
  assert.ok(platform.databases.has('rehearsal-backup-20250101-000000000-zzzzzz'), 'another group is never touched')
  assert.ok(platform.databases.has('course-notes'), 'a database this job did not name is never touched')
})

test('rejected credentials and an unavailable provider keep every earlier copy', async () => {
  const { platform, directory, backUp, backupCopies } = await prepareOffSiteBackup()
  const first = await backUp()
  assert.ok(first.isOk())
  const kept = backupCopies()

  const rejected = await backUp(platform.destination({ platformApiToken: 'revoked-token' }))
  assert.ok(rejected.isErr() && rejected.error._tag === DATABASE_BACKUP_ERROR_NAME.OFF_SITE_COPY_FAILED)
  assert.match(rejected.error.message, /HTTP 401/)
  assert.doesNotMatch(rejected.error.message, /revoked-token/, 'the token is never reported')
  assert.equal(platform.requests.filter((request) => request.route === 'create' && request.status === 401).length, 1, 'a 401 is not retried')
  assert.deepEqual(backupCopies(), kept)
  assert.equal((await listDatabaseBackupSnapshots(join(directory, 'backups'))).length, 2, 'the local snapshot is kept')

  platform.requests.length = 0
  platform.setUnavailable(true)
  const unavailable = await backUp()
  platform.setUnavailable(false)
  assert.ok(unavailable.isErr() && unavailable.error._tag === DATABASE_BACKUP_ERROR_NAME.OFF_SITE_COPY_FAILED)
  assert.match(unavailable.error.message, /HTTP 503/)
  // Two copy attempts, each one create plus up to three cleanup deletions.
  assert.equal(platform.requests.filter((request) => request.route === 'create').length, 2)
  assert.equal(platform.requests.filter((request) => request.route === 'delete').length, 6)
  assert.deepEqual(backupCopies(), kept)
})

test('an interrupted upload or a copy that differs is deleted before it counts', async () => {
  const { platform, backUp, backupCopies } = await prepareOffSiteBackup()
  const first = await backUp()
  assert.ok(first.isOk())

  platform.failNext('upload', 'interrupt')
  platform.failNext('token', 503)
  const recovered = await backUp()
  assert.ok(recovered.isOk(), recovered.isErr() ? recovered.error.message : '')
  assert.deepEqual(backupCopies(), [first.value.offSiteCopy!.databaseName, recovered.value.offSiteCopy!.databaseName])

  platform.failNext('upload', 'interrupt', 'interrupt')
  const interrupted = await backUp()
  assert.ok(interrupted.isErr() && interrupted.error._tag === DATABASE_BACKUP_ERROR_NAME.OFF_SITE_COPY_FAILED)
  assert.match(interrupted.error.message, /upload snapshot failed/)

  platform.tamperWithNextUpload('DELETE FROM backup_probe')
  platform.tamperWithNextUpload('DELETE FROM backup_probe')
  const differing = await backUp()
  assert.ok(differing.isErr() && differing.error._tag === DATABASE_BACKUP_ERROR_NAME.OFF_SITE_COPY_FAILED)
  assert.match(differing.error.message, /differs from the snapshot: row count of backup_probe/)

  assert.deepEqual(backupCopies(), [first.value.offSiteCopy!.databaseName, recovered.value.offSiteCopy!.databaseName])
})

test('a snapshot Turso cannot import is refused before anything is created', async () => {
  const { platform, directory, backUp } = await prepareOffSiteBackup()
  const largePagePath = join(directory, 'large-pages.sqlite')
  const client = createClient({ url: `file:${largePagePath}` })
  await client.execute('PRAGMA page_size = 8192')
  await client.execute('PRAGMA journal_mode = WAL')
  await migrate(drizzle(client), { migrationsFolder: MIGRATIONS_FOLDER })
  client.close()

  const result = await backUp(platform.destination(), largePagePath)
  assert.ok(result.isErr() && result.error._tag === DATABASE_BACKUP_ERROR_NAME.OFF_SITE_COPY_FAILED)
  assert.match(result.error.message, /page size 8192 is not 4096/)
  assert.deepEqual(platform.requests, [])
})
