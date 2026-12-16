/**
 * Writes a verified snapshot of the live database and, when Turso is
 * configured, a verified off-site copy. Run it on demand or from a host timer,
 * never inside the API: `pnpm compose run --rm backup` (docs/deployment.md).
 *
 * Imported through the `#`-prefixed subpath map so it runs from the compiled
 * output in the image. Exit status: 0 complete, 1 failed, 2 misconfigured.
 */
import { z } from 'zod'
import { DATABASE_BACKUP_ERROR_NAME, runDatabaseBackup } from '#db/database-backup'
import {
  type DatabaseBackupLogDetails,
  describeTursoBackupDestination,
} from '#db/turso-backup-destination'

const DatabaseBackupEnvironmentSchema = z
  .object({
    DATABASE_PATH: z.string().min(1),
    REHEARSAL_BACKUP_DIRECTORY: z.string().min(1),
    REHEARSAL_BACKUP_LOCAL_RETENTION: z.coerce.number().int().min(1).default(2),
    REHEARSAL_BACKUP_REMOTE_RETENTION: z.coerce.number().int().min(1).default(3),
    REHEARSAL_BACKUP_TIMEOUT_SECONDS: z.coerce.number().int().min(60).default(1_800),
    REHEARSAL_BACKUP_TURSO_ORGANIZATION: z.string().default(''),
    REHEARSAL_BACKUP_TURSO_GROUP: z.string().default(''),
    REHEARSAL_BACKUP_TURSO_API_TOKEN: z.string().default(''),
  })
  .refine(
    (environment) =>
      [
        environment.REHEARSAL_BACKUP_TURSO_ORGANIZATION,
        environment.REHEARSAL_BACKUP_TURSO_GROUP,
        environment.REHEARSAL_BACKUP_TURSO_API_TOKEN,
      ].filter(Boolean).length % 3 === 0,
    {
      message:
        'set all of REHEARSAL_BACKUP_TURSO_ORGANIZATION, REHEARSAL_BACKUP_TURSO_GROUP and REHEARSAL_BACKUP_TURSO_API_TOKEN, or none',
    },
  )

function report(event: string, details: DatabaseBackupLogDetails = {}) {
  console.log(JSON.stringify({ event: `database-backup.${event}`, ...details }))
}

const parsed = DatabaseBackupEnvironmentSchema.safeParse(process.env)
if (!parsed.success) {
  // Names and rules only: values may be credentials.
  for (const issue of parsed.error.issues)
    console.error(`invalid backup configuration: ${issue.path.join('.') || 'Turso'}: ${issue.message}`)
  process.exit(2)
}
const environment = parsed.data
const timeoutMs = environment.REHEARSAL_BACKUP_TIMEOUT_SECONDS * 1_000
// The snapshot itself is one synchronous SQLite statement; this exits once it
// returns if the deadline has long passed. The lock is released with the process.
setTimeout(() => {
  report('deadline-exceeded', { timeoutSeconds: environment.REHEARSAL_BACKUP_TIMEOUT_SECONDS })
  process.exit(1)
}, timeoutMs + 30_000).unref()

const offSite = environment.REHEARSAL_BACKUP_TURSO_API_TOKEN
  ? describeTursoBackupDestination({
      platformApiToken: environment.REHEARSAL_BACKUP_TURSO_API_TOKEN,
      organization: environment.REHEARSAL_BACKUP_TURSO_ORGANIZATION,
      group: environment.REHEARSAL_BACKUP_TURSO_GROUP,
      retainedCopies: environment.REHEARSAL_BACKUP_REMOTE_RETENTION,
    })
  : null
if (!offSite) report('off-site-copy-disabled')

const result = await runDatabaseBackup({
  databasePath: environment.DATABASE_PATH,
  backupDirectory: environment.REHEARSAL_BACKUP_DIRECTORY,
  retainedLocalSnapshots: environment.REHEARSAL_BACKUP_LOCAL_RETENTION,
  offSite,
  deadline: AbortSignal.timeout(timeoutMs),
  log: report,
})

if (result.isErr()) {
  const failure = result.error.match({
    [DATABASE_BACKUP_ERROR_NAME.ALREADY_RUNNING]: (error) => ({ reason: error.message }),
    [DATABASE_BACKUP_ERROR_NAME.SNAPSHOT_FAILED]: (error) => ({ reason: error.message }),
    [DATABASE_BACKUP_ERROR_NAME.SNAPSHOT_REJECTED]: (error) => ({
      reason: error.message,
      problems: error.problems,
    }),
    [DATABASE_BACKUP_ERROR_NAME.OFF_SITE_COPY_FAILED]: (error) => ({
      reason: error.message,
      keptSnapshot: error.snapshotPath,
    }),
  })
  report('failed', { error: result.error._tag, ...failure })
  process.exit(1)
}
const { snapshot, offSiteCopy, removedLocalSnapshots, removedOffSiteCopies, warnings } =
  result.value
report('completed', {
  snapshot: snapshot.snapshotFileName,
  byteSize: snapshot.byteSize,
  sha256: snapshot.sha256,
  offSiteCopy: offSiteCopy?.databaseName ?? null,
  removedLocalSnapshots,
  removedOffSiteCopies,
  warnings,
})
process.exit(warnings.length > 0 ? 1 : 0)
