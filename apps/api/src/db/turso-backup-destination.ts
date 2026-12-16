/**
 * Off-site copies of verified snapshots in Turso. Each snapshot becomes a new
 * database created from the uploaded file
 * (https://docs.turso.tech/api-reference/databases/upload) in a group that
 * holds nothing else. The copy is verified through the database's HTTP query
 * API before any older copy is removed. Turso is never read or written by the
 * API or the voice worker: only this backup job holds the platform token.
 */
import { randomBytes } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { Readable } from 'node:stream'
import { setTimeout as delay } from 'node:timers/promises'
import { z } from 'zod'
import {
  SQLITE_SNAPSHOT_DESCRIPTION_SQL,
  type SqliteSnapshotMigrationMetadata,
} from './sqlite-snapshot.js'

export const TURSO_BACKUP_DATABASE_NAME_PREFIX = 'rehearsal-backup'
const TURSO_BACKUP_DATABASE_NAME_PATTERN =
  /^rehearsal-backup-\d{8}-\d{9}-[a-z0-9]{6}$/
/** Upload requirements (https://docs.turso.tech/api-reference/databases/upload). */
export const TURSO_BACKUP_UPLOAD_PAGE_SIZE = 4096
const TURSO_BACKUP_DATABASE_TOKEN_EXPIRATION = '30m'
const TURSO_BACKUP_ERROR_DETAIL_LIMIT = 200

/** Structured progress for the backup job's log: names, sizes and counts only. */
export type DatabaseBackupLogDetails = Readonly<
  Record<
    string,
    string | number | boolean | null | readonly string[] | Readonly<Record<string, number>>
  >
>
export type DatabaseBackupLog = (event: string, details: DatabaseBackupLogDetails) => void

export interface TursoBackupDestination {
  platformApiToken: string
  organization: string
  /** A group that holds only this deployment's backup copies. */
  group: string
  retainedCopies: number
  platformApiUrl: string
  databaseUrl: (hostname: string) => string
  requestTimeoutMs: number
  requestAttempts: number
  retryDelayMs: number
  copyAttempts: number
}

export function describeTursoBackupDestination(
  configured: Pick<
    TursoBackupDestination,
    'platformApiToken' | 'organization' | 'group' | 'retainedCopies'
  > &
    Partial<TursoBackupDestination>,
): TursoBackupDestination {
  return {
    platformApiUrl: 'https://api.turso.tech',
    databaseUrl: (hostname) => `https://${hostname}`,
    requestTimeoutMs: 30_000,
    requestAttempts: 3,
    retryDelayMs: 2_000,
    copyAttempts: 2,
    ...configured,
  }
}

export interface TursoBackupSnapshot {
  path: string
  pageSize: number
  autoVacuum: number
  journalMode: string
  migrations: SqliteSnapshotMigrationMetadata
  tableRowCounts: Record<string, number>
}

/** A failed Turso request. Never carries tokens, headers or row data. */
export class TursoBackupRequestFailure extends Error {
  constructor(
    readonly operation: string,
    readonly status: number | null,
    detail: string,
  ) {
    super(
      `${operation} failed${status === null ? '' : ` with HTTP ${status}`}: ${detail}`,
    )
  }

  get retryable() {
    return this.status === null || this.status === 429 || this.status >= 500
  }
}

export class TursoBackupVerificationFailure extends Error {}

const TursoErrorBodySchema = z.object({ error: z.string() })
const TursoCreatedDatabaseSchema = z.object({
  database: z.object({ Hostname: z.string().min(1) }),
})
const TursoDatabaseListSchema = z.object({
  databases: z.array(
    z.object({ Name: z.string(), Hostname: z.string(), group: z.string().optional() }),
  ),
})
const TursoDatabaseTokenSchema = z.object({ jwt: z.string().min(1) })
const TursoPipelineCellSchema = z.object({
  type: z.string(),
  value: z.union([z.string(), z.number(), z.null()]).optional(),
})
const TursoPipelineResponseSchema = z.object({
  results: z.array(
    z.discriminatedUnion('type', [
      z.object({
        type: z.literal('ok'),
        response: z.object({
          result: z
            .object({ rows: z.array(z.array(TursoPipelineCellSchema)) })
            .optional(),
        }),
      }),
      z.object({
        type: z.literal('error'),
        error: z.object({ message: z.string() }),
      }),
    ]),
  ),
})

/**
 * A unique name shared by local snapshots and off-site copies. Its UTC time to
 * the millisecond makes names sort by age.
 */
export function createDatabaseBackupName(now: Date) {
  const stamp = now.toISOString().replace(/[-:.]/g, '').replace('T', '-').slice(0, 18)
  const suffix = randomBytes(6)
    .toString('base64url')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '0')
    .slice(0, 6)
  return `${TURSO_BACKUP_DATABASE_NAME_PREFIX}-${stamp}-${suffix}`
}

export function isTursoBackupDatabaseName(name: string) {
  return TURSO_BACKUP_DATABASE_NAME_PATTERN.test(name)
}

export function findTursoBackupUploadIneligibility(
  snapshot: Pick<TursoBackupSnapshot, 'pageSize' | 'autoVacuum' | 'journalMode'>,
) {
  const problems: string[] = []
  if (snapshot.pageSize !== TURSO_BACKUP_UPLOAD_PAGE_SIZE)
    problems.push(`page size ${snapshot.pageSize} is not ${TURSO_BACKUP_UPLOAD_PAGE_SIZE}`)
  if (snapshot.autoVacuum !== 0) problems.push('auto_vacuum is enabled')
  if (snapshot.journalMode !== 'wal') problems.push('the file is not in WAL mode')
  return problems
}

function parseJsonText(text: string) {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

async function readTursoErrorDetail(response: Response) {
  const body = TursoErrorBodySchema.safeParse(
    parseJsonText(await response.text().catch(() => '')),
  )
  return body.success
    ? body.data.error.slice(0, TURSO_BACKUP_ERROR_DETAIL_LIMIT)
    : response.statusText || 'no detail'
}

async function parseTursoResponse<T>(
  response: Response,
  schema: z.ZodType<T>,
  operation: string,
) {
  const parsed = schema.safeParse(parseJsonText(await response.text()))
  if (!parsed.success)
    throw new TursoBackupRequestFailure(operation, response.status, 'unexpected response')
  return parsed.data
}

interface TursoRequest {
  operation: string
  url: string
  method: string
  token: string
  body?: string | ReadableStream
  headers?: Record<string, string>
  /** Repeat on network failures, 429 and 5xx. Only for repeatable requests. */
  retry: boolean
  /** Bounded by the deadline only, for uploads and dumps. */
  unbounded?: boolean
  /** Treat this status as success, such as 404 for a deletion. */
  acceptStatus?: number
}

async function requestTurso(
  destination: TursoBackupDestination,
  request: TursoRequest,
  deadline: AbortSignal,
) {
  const attempts = request.retry ? destination.requestAttempts : 1
  let failure = new TursoBackupRequestFailure(request.operation, null, 'not attempted')
  for (let attempt = 1; attempt <= attempts; attempt++) {
    deadline.throwIfAborted()
    try {
      const response = await fetch(request.url, {
        method: request.method,
        headers: { authorization: `Bearer ${request.token}`, ...request.headers },
        body: request.body,
        // Node's fetch requires it for a streamed body and accepts it for any.
        duplex: 'half',
        signal: request.unbounded
          ? deadline
          : AbortSignal.any([deadline, AbortSignal.timeout(destination.requestTimeoutMs)]),
      } as RequestInit)
      if (response.ok || response.status === request.acceptStatus) return response
      failure = new TursoBackupRequestFailure(
        request.operation,
        response.status,
        await readTursoErrorDetail(response),
      )
    } catch (error) {
      if (deadline.aborted) throw deadline.reason
      failure = new TursoBackupRequestFailure(
        request.operation,
        null,
        error instanceof Error ? error.name : 'network failure',
      )
    }
    if (!failure.retryable || attempt === attempts) break
    await delay(destination.retryDelayMs * attempt, undefined, { signal: deadline })
  }
  throw failure
}

function platformUrl(destination: TursoBackupDestination, path: string) {
  return `${destination.platformApiUrl}/v1/organizations/${encodeURIComponent(destination.organization)}${path}`
}

/** This deployment's backup copies, newest first. */
export async function listTursoBackupCopies(
  destination: TursoBackupDestination,
  deadline: AbortSignal,
) {
  const operation = 'list backup databases'
  const response = await requestTurso(
    destination,
    {
      operation,
      method: 'GET',
      url: platformUrl(
        destination,
        `/databases?group=${encodeURIComponent(destination.group)}`,
      ),
      token: destination.platformApiToken,
      retry: true,
    },
    deadline,
  )
  const { databases } = await parseTursoResponse(
    response,
    TursoDatabaseListSchema,
    operation,
  )
  return databases
    .filter(
      (database) =>
        database.group === destination.group &&
        isTursoBackupDatabaseName(database.Name),
    )
    .sort((left, right) => right.Name.localeCompare(left.Name))
}

async function mintTursoDatabaseToken(
  destination: TursoBackupDestination,
  databaseName: string,
  authorization: 'full-access' | 'read-only',
  deadline: AbortSignal,
) {
  const operation = `mint ${authorization} database token`
  const response = await requestTurso(
    destination,
    {
      operation,
      method: 'POST',
      url: platformUrl(
        destination,
        `/databases/${encodeURIComponent(databaseName)}/auth/tokens?expiration=${TURSO_BACKUP_DATABASE_TOKEN_EXPIRATION}&authorization=${authorization}`,
      ),
      token: destination.platformApiToken,
      retry: true,
    },
    deadline,
  )
  return (await parseTursoResponse(response, TursoDatabaseTokenSchema, operation)).jwt
}

export async function deleteTursoBackupCopy(
  destination: TursoBackupDestination,
  databaseName: string,
  deadline: AbortSignal,
) {
  if (!isTursoBackupDatabaseName(databaseName))
    throw new Error('refusing to delete a database this job does not own')
  await requestTurso(
    destination,
    {
      operation: 'delete backup database',
      method: 'DELETE',
      url: platformUrl(destination, `/databases/${encodeURIComponent(databaseName)}`),
      token: destination.platformApiToken,
      retry: true,
      acceptStatus: 404,
    },
    deadline,
  )
}

async function queryTursoDatabase(
  destination: TursoBackupDestination,
  hostname: string,
  token: string,
  statements: string[],
  deadline: AbortSignal,
) {
  const operation = 'query backup database'
  const response = await requestTurso(
    destination,
    {
      operation,
      method: 'POST',
      url: `${destination.databaseUrl(hostname)}/v2/pipeline`,
      token,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        requests: [
          ...statements.map((sql) => ({ type: 'execute', stmt: { sql } })),
          { type: 'close' },
        ],
      }),
      retry: true,
    },
    deadline,
  )
  const { results } = await parseTursoResponse(
    response,
    TursoPipelineResponseSchema,
    operation,
  )
  return statements.map((_, index) => {
    const result = results[index]
    if (result?.type !== 'ok')
      throw new TursoBackupVerificationFailure(
        `a verification query failed: ${(result?.error.message ?? 'no result').slice(0, TURSO_BACKUP_ERROR_DETAIL_LIMIT)}`,
      )
    return (result.response.result?.rows ?? []).map((row) =>
      row.map((cell) => (cell.type === 'null' ? null : String(cell.value))),
    )
  })
}

/** Compare the copy's migration metadata and row counts with the snapshot. */
async function verifyTursoBackupCopy(
  destination: TursoBackupDestination,
  hostname: string,
  token: string,
  snapshot: TursoBackupSnapshot,
  deadline: AbortSignal,
) {
  const tables = Object.keys(snapshot.tableRowCounts)
  const [migrationCount, latestMigration, ...tableCounts] =
    await queryTursoDatabase(
      destination,
      hostname,
      token,
      [
        SQLITE_SNAPSHOT_DESCRIPTION_SQL.migrationCount,
        SQLITE_SNAPSHOT_DESCRIPTION_SQL.latestMigration,
        ...tables.map(SQLITE_SNAPSHOT_DESCRIPTION_SQL.tableRowCount),
      ],
      deadline,
    )
  const mismatches: string[] = []
  if (Number(migrationCount?.[0]?.[0]) !== snapshot.migrations.count)
    mismatches.push('migration count')
  if (
    latestMigration?.[0]?.[0] !== snapshot.migrations.latestHash ||
    Number(latestMigration?.[0]?.[1]) !== snapshot.migrations.latestCreatedAt
  )
    mismatches.push('latest migration')
  tables.forEach((table, index) => {
    if (Number(tableCounts[index]?.[0]?.[0]) !== snapshot.tableRowCounts[table])
      mismatches.push(`row count of ${table}`)
  })
  if (mismatches.length > 0)
    throw new TursoBackupVerificationFailure(
      `the off-site copy differs from the snapshot: ${mismatches.join(', ')}`,
    )
}

async function attemptTursoBackupCopy(
  destination: TursoBackupDestination,
  databaseName: string,
  snapshot: TursoBackupSnapshot,
  deadline: AbortSignal,
) {
  const operation = 'create backup database'
  const created = await requestTurso(
    destination,
    {
      operation,
      method: 'POST',
      url: platformUrl(destination, '/databases'),
      token: destination.platformApiToken,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: databaseName,
        group: destination.group,
        seed: { type: 'database_upload' },
      }),
      retry: false,
    },
    deadline,
  )
  const { database } = await parseTursoResponse(
    created,
    TursoCreatedDatabaseSchema,
    operation,
  )
  const uploadToken = await mintTursoDatabaseToken(
    destination,
    databaseName,
    'full-access',
    deadline,
  )
  const { size } = await stat(snapshot.path)
  await requestTurso(
    destination,
    {
      operation: 'upload snapshot',
      method: 'POST',
      url: `${destination.databaseUrl(database.Hostname)}/v1/upload`,
      token: uploadToken,
      headers: { 'content-length': String(size) },
      body: Readable.toWeb(createReadStream(snapshot.path)) as ReadableStream,
      retry: false,
      unbounded: true,
    },
    deadline,
  )
  const readToken = await mintTursoDatabaseToken(
    destination,
    databaseName,
    'read-only',
    deadline,
  )
  await verifyTursoBackupCopy(
    destination,
    database.Hostname,
    readToken,
    snapshot,
    deadline,
  )
}

/**
 * Create a new off-site copy and verify it. A failed attempt deletes the
 * database it created, so a partial copy never counts as a backup. Older
 * copies are not touched here.
 */
export async function storeVerifiedTursoBackupCopy(
  destination: TursoBackupDestination,
  snapshot: TursoBackupSnapshot,
  now: () => Date,
  deadline: AbortSignal,
  log: DatabaseBackupLog,
) {
  const ineligibility = findTursoBackupUploadIneligibility(snapshot)
  if (ineligibility.length > 0)
    throw new TursoBackupVerificationFailure(
      `the snapshot cannot be uploaded: ${ineligibility.join('; ')}`,
    )
  let failure: Error = new TursoBackupVerificationFailure('no copy was attempted')
  for (let attempt = 1; attempt <= destination.copyAttempts; attempt++) {
    const databaseName = createDatabaseBackupName(now())
    try {
      await attemptTursoBackupCopy(destination, databaseName, snapshot, deadline)
      return { databaseName }
    } catch (error) {
      failure = error instanceof Error ? error : new Error('unknown failure')
      log('off-site-copy-attempt-failed', {
        attempt,
        databaseName,
        reason: failure.message,
      })
      const conflict =
        failure instanceof TursoBackupRequestFailure && failure.status === 409
      // The name is unique to this attempt, so removing it cannot touch
      // another copy. A conflict means the name was not ours to remove.
      if (!conflict && !deadline.aborted) {
        try {
          await deleteTursoBackupCopy(destination, databaseName, deadline)
        } catch (cleanupError) {
          log('off-site-copy-cleanup-failed', {
            databaseName,
            reason:
              cleanupError instanceof Error ? cleanupError.message : 'unknown failure',
          })
        }
      }
      const retryable =
        failure instanceof TursoBackupVerificationFailure ||
        (failure instanceof TursoBackupRequestFailure && failure.retryable)
      if (!retryable || deadline.aborted) break
    }
  }
  throw failure
}

/**
 * Keep the newest `retainedCopies` backup copies, always including the copy
 * just verified, and delete the older ones this job owns.
 */
export async function rotateTursoBackupCopies(
  destination: TursoBackupDestination,
  verifiedDatabaseName: string,
  deadline: AbortSignal,
) {
  const copies = (await listTursoBackupCopies(destination, deadline)).map(
    (copy) => copy.Name,
  )
  const retained = new Set(
    [
      verifiedDatabaseName,
      ...copies.filter((name) => name !== verifiedDatabaseName),
    ].slice(0, destination.retainedCopies),
  )
  const removed: string[] = []
  const failures: string[] = []
  for (const name of copies.filter((copy) => !retained.has(copy))) {
    try {
      await deleteTursoBackupCopy(destination, name, deadline)
      removed.push(name)
    } catch (error) {
      failures.push(`${name}: ${error instanceof Error ? error.message : 'unknown failure'}`)
    }
  }
  return { removed, failures }
}

/** Download a copy as SQL text through the database's dump endpoint. */
export async function downloadTursoBackupCopyDump(
  destination: TursoBackupDestination,
  databaseName: string,
  deadline: AbortSignal,
) {
  const copy = (await listTursoBackupCopies(destination, deadline)).find(
    (candidate) => candidate.Name === databaseName,
  )
  if (!copy)
    throw new TursoBackupRequestFailure(
      'find backup database',
      404,
      'no backup copy with that name in the backup group',
    )
  const token = await mintTursoDatabaseToken(
    destination,
    databaseName,
    'read-only',
    deadline,
  )
  const response = await requestTurso(
    destination,
    {
      operation: 'download backup dump',
      method: 'GET',
      url: `${destination.databaseUrl(copy.Hostname)}/dump`,
      token,
      retry: true,
      unbounded: true,
    },
    deadline,
  )
  return response.text()
}
