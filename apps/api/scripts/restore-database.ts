/**
 * Rebuilds a backup into a new database file and checks that this image can
 * run on it. It never touches the live database; the cutover is a separate,
 * explicit step (docs/deployment.md).
 *
 *   node scripts/restore-database.ts --list
 *   node scripts/restore-database.ts --snapshot /backups/<name>.sqlite --output /backups/restored.sqlite
 *   node scripts/restore-database.ts --turso-database <name> --output /backups/restored.sqlite
 *
 * Exit status: 0 restored and verified, 1 refused or failed, 2 misuse.
 */
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { listDatabaseBackupSnapshots } from '#db/database-backup'
import { DATABASE_RESTORE_ERROR_NAME, restoreDatabaseBackup } from '#db/database-restore'
import {
  type DatabaseBackupLogDetails,
  describeTursoBackupDestination,
  listTursoBackupCopies,
} from '#db/turso-backup-destination'

const { values } = parseArgs({
  options: {
    list: { type: 'boolean', default: false },
    snapshot: { type: 'string' },
    'turso-database': { type: 'string' },
    output: { type: 'string' },
  },
})

function report(event: string, details: DatabaseBackupLogDetails = {}) {
  console.log(JSON.stringify({ event: `database-restore.${event}`, ...details }))
}

const deadline = AbortSignal.timeout(
  Number(process.env.REHEARSAL_BACKUP_TIMEOUT_SECONDS ?? 1_800) * 1_000,
)
const turso =
  process.env.REHEARSAL_BACKUP_TURSO_API_TOKEN &&
  process.env.REHEARSAL_BACKUP_TURSO_ORGANIZATION &&
  process.env.REHEARSAL_BACKUP_TURSO_GROUP
    ? describeTursoBackupDestination({
        platformApiToken: process.env.REHEARSAL_BACKUP_TURSO_API_TOKEN,
        organization: process.env.REHEARSAL_BACKUP_TURSO_ORGANIZATION,
        group: process.env.REHEARSAL_BACKUP_TURSO_GROUP,
        retainedCopies: 1,
      })
    : null

if (values.list) {
  const directory = process.env.REHEARSAL_BACKUP_DIRECTORY
  report('local-snapshots', {
    snapshots: directory
      ? (await listDatabaseBackupSnapshots(directory)).map((name) => `${join(directory, name)}.sqlite`)
      : [],
  })
  report('off-site-copies', {
    copies: turso
      ? (await listTursoBackupCopies(turso, deadline)).map((copy) => copy.Name)
      : 'Turso is not configured',
  })
  process.exit(0)
}

if (!values.output || Boolean(values.snapshot) === Boolean(values['turso-database'])) {
  console.error('use --output with exactly one of --snapshot or --turso-database, or --list')
  process.exit(2)
}
if (values['turso-database'] && !turso) {
  console.error('restoring from Turso needs the REHEARSAL_BACKUP_TURSO_* configuration')
  process.exit(2)
}

const result = await restoreDatabaseBackup({
  source: values.snapshot
    ? { kind: 'local-snapshot', snapshotPath: values.snapshot }
    : { kind: 'turso', databaseName: values['turso-database']!, destination: turso! },
  outputPath: values.output,
  migrationsFolder: join(import.meta.dirname, '..', 'drizzle'),
  deadline,
})

if (result.isErr()) {
  const refusal = result.error.match({
    [DATABASE_RESTORE_ERROR_NAME.OUTPUT_EXISTS]: (error) => ({ reason: error.message }),
    [DATABASE_RESTORE_ERROR_NAME.SOURCE_UNAVAILABLE]: (error) => ({ reason: error.message }),
    [DATABASE_RESTORE_ERROR_NAME.CHECKSUM_MISMATCH]: (error) => ({ reason: error.message }),
    [DATABASE_RESTORE_ERROR_NAME.VALIDATION_FAILED]: (error) => ({
      reason: error.message,
      problems: error.problems,
    }),
    [DATABASE_RESTORE_ERROR_NAME.MIGRATIONS_INCOMPATIBLE]: (error) => ({
      reason: error.message,
      unknownMigrationCount: error.unknownMigrationCount,
    }),
  })
  report('refused', { error: result.error._tag, ...refusal })
  process.exit(1)
}
report('verified', { ...result.value })
