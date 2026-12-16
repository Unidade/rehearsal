/**
 * A local stand-in for the parts of Turso's Platform API and database HTTP API
 * the backup job uses, shaped after the documented requests and responses.
 * Uploaded files are kept in a temporary directory and queried with libsql.
 * It knows nothing about Turso internals: the SQL dump it serves imitates
 * `sqlite3 .dump`, so a restore from a real dump still needs one rehearsal
 * with operator credentials.
 */
import { createClient, type Client } from '@libsql/client'
import { randomUUID } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { z } from 'zod'
import {
  describeTursoBackupDestination,
  type TursoBackupDestination,
} from '../../src/db/turso-backup-destination.js'

export const FAKE_TURSO_ORGANIZATION = 'fake-organization'
export const FAKE_TURSO_BACKUP_GROUP = 'rehearsal-backups'
export const FAKE_TURSO_OTHER_GROUP = 'other-application'
const FAKE_TURSO_PLATFORM_TOKEN = 'fake-platform-token'

type FakeTursoRoute = 'create' | 'list' | 'delete' | 'token' | 'upload' | 'pipeline' | 'dump'
type FakeTursoFailure = number | 'interrupt'
type FakeTursoJson =
  | string
  | number
  | boolean
  | null
  | FakeTursoJson[]
  | { [key: string]: FakeTursoJson }
interface FakeTursoReply {
  status: number
  json?: FakeTursoJson
  text?: string
}

interface FakeTursoDatabase {
  name: string
  group: string
  hostname: string
  filePath: string | null
}

function sendJson(response: ServerResponse, status: number, body: FakeTursoJson) {
  response.writeHead(status, { 'content-type': 'application/json' })
  response.end(JSON.stringify(body))
}

async function readBody(request: IncomingMessage) {
  const chunks: Buffer[] = []
  for await (const chunk of request) chunks.push(chunk as Buffer)
  return Buffer.concat(chunks)
}

function describeUploadProblem(file: Buffer) {
  if (file.subarray(0, 16).toString('latin1') !== 'SQLite format 3\0') return 'not a SQLite file'
  if (file.readUInt16BE(16) !== 4096) return 'page size must be 4096'
  if (file[18] !== 2 || file[19] !== 2) return 'the database must be in WAL mode'
  if (file.readUInt32BE(52) !== 0) return 'auto_vacuum must be disabled'
  return null
}

/** Hrana cells: integers travel as strings to keep their precision. */
const FakeTursoPipelineValueSchema = z.union([
  z.null().transform(() => ({ type: 'null' })),
  z.number().int().transform((value) => ({ type: 'integer', value: String(value) })),
  z.number().transform((value) => ({ type: 'float', value })),
  z.bigint().transform((value) => ({ type: 'integer', value: String(value) })),
  z.string().transform((value) => ({ type: 'text', value })),
  z.instanceof(ArrayBuffer).transform((value) => ({
    type: 'blob',
    base64: Buffer.from(value).toString('base64'),
  })),
])

/** Imitates `sqlite3 .dump`; SQLite's quote() writes each value as a literal. */
async function dumpSqliteDatabase(client: Client) {
  const lines = ['PRAGMA foreign_keys=OFF;', 'BEGIN TRANSACTION;']
  const tables = await client.execute(
    "SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY rowid",
  )
  for (const table of tables.rows) {
    lines.push(`${String(table.sql)};`)
    const quoted = `"${String(table.name).replaceAll('"', '""')}"`
    const columns = await client.execute({
      sql: 'SELECT name FROM pragma_table_info(?)',
      args: [String(table.name)],
    })
    const values = columns.rows
      .map((column) => `quote("${String(column.name).replaceAll('"', '""')}")`)
      .join(` || ',' || `)
    const insertPrefix = `INSERT INTO ${quoted} VALUES(`.replaceAll("'", "''")
    const rows = await client.execute(
      `SELECT '${insertPrefix}' || ${values} || ');' AS line FROM ${quoted}`,
    )
    for (const row of rows.rows) lines.push(String(row.line))
  }
  const schema = await client.execute(
    "SELECT sql FROM sqlite_master WHERE type IN ('index', 'trigger', 'view') AND sql IS NOT NULL ORDER BY rowid",
  )
  for (const object of schema.rows) lines.push(`${String(object.sql)};`)
  lines.push('COMMIT;')
  return lines.join('\n')
}

export async function startFakeTursoPlatform() {
  const directory = await mkdtemp(join(tmpdir(), 'rehearsal-fake-turso-'))
  const databases = new Map<string, FakeTursoDatabase>()
  const failures = new Map<FakeTursoRoute, FakeTursoFailure[]>()
  /** Method, route and status of every request; never tokens or bodies. */
  const requests: Array<{ route: FakeTursoRoute; status: number }> = []
  let unavailable = false
  const pendingTampering: string[] = []

  function databaseToken(name: string, authorization: string) {
    return `database:${name}:${authorization}`
  }

  async function handle(
    route: FakeTursoRoute,
    request: IncomingMessage,
    response: ServerResponse,
    respond: () => Promise<FakeTursoReply>,
  ) {
    const failure = failures.get(route)?.shift()
    if (failure === 'interrupt') {
      // Drop the connection mid-transfer, after the first chunk of a body.
      if (route === 'upload') request.once('data', () => request.socket.destroy())
      else request.socket.destroy()
      requests.push({ route, status: 0 })
      return
    }
    const reply: FakeTursoReply = unavailable
      ? { status: 503, json: { error: 'service unavailable' } }
      : failure
        ? { status: failure, json: { error: `injected failure ${failure}` } }
        : await respond()
    requests.push({ route, status: reply.status })
    if (reply.json !== undefined) sendJson(response, reply.status, reply.json)
    else {
      response.writeHead(reply.status, { 'content-type': 'text/plain' })
      response.end(reply.text ?? '')
    }
  }

  function authorizePlatform(request: IncomingMessage) {
    return request.headers.authorization === `Bearer ${FAKE_TURSO_PLATFORM_TOKEN}`
  }

  function findByHostname(hostname: string) {
    return [...databases.values()].find((database) => database.hostname === hostname)
  }

  function authorizeDatabase(request: IncomingMessage, database: FakeTursoDatabase, write: boolean) {
    const allowed = [databaseToken(database.name, 'full-access')]
    if (!write) allowed.push(databaseToken(database.name, 'read-only'))
    return allowed.some((token) => request.headers.authorization === `Bearer ${token}`)
  }

  async function queryUploadedDatabase<T>(database: FakeTursoDatabase, run: (client: Client) => Promise<T>) {
    const client = createClient({ url: `file:${database.filePath}` })
    try {
      return await run(client)
    } finally {
      client.close()
    }
  }

  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? '/', 'http://fake-turso.test')
    const path = url.pathname.split('/').filter(Boolean)
    const unauthorized = (): FakeTursoReply => ({
      status: 401,
      json: { error: 'invalid or missing token' },
    })

    if (path[0] === 'v1' && path[1] === 'organizations') {
      if (path[2] !== FAKE_TURSO_ORGANIZATION || path[3] !== 'databases')
        return sendJson(response, 404, { error: 'organization not found' })
      const name = path[4] ? decodeURIComponent(path[4]) : undefined
      if (request.method === 'POST' && !name)
        return handle('create', request, response, async (): Promise<FakeTursoReply> => {
          if (!authorizePlatform(request)) return unauthorized()
          const body = JSON.parse((await readBody(request)).toString('utf8'))
          if (![FAKE_TURSO_BACKUP_GROUP, FAKE_TURSO_OTHER_GROUP].includes(body.group))
            return { status: 400, json: { error: 'group not found' } }
          if (databases.has(body.name))
            return { status: 409, json: { error: 'database with name already exists' } }
          const database = {
            name: body.name,
            group: body.group,
            hostname: `${body.name}-${FAKE_TURSO_ORGANIZATION}.turso.test`,
            filePath: null,
          }
          databases.set(database.name, database)
          return { status: 200, json: { database: { DbId: randomUUID(), Hostname: database.hostname, Name: database.name } } }
        })
      if (request.method === 'GET' && !name)
        return handle('list', request, response, async (): Promise<FakeTursoReply> => {
          if (!authorizePlatform(request)) return unauthorized()
          const group = url.searchParams.get('group')
          return {
            status: 200,
            json: {
              databases: [...databases.values()]
                .filter((database) => !group || database.group === group)
                .map((database) => ({
                  Name: database.name,
                  DbId: randomUUID(),
                  Hostname: database.hostname,
                  group: database.group,
                })),
            },
          }
        })
      if (request.method === 'DELETE' && name)
        return handle('delete', request, response, async (): Promise<FakeTursoReply> => {
          if (!authorizePlatform(request)) return unauthorized()
          const database = databases.get(name)
          if (!database) return { status: 404, json: { error: 'record not found' } }
          databases.delete(name)
          if (database.filePath) await rm(database.filePath, { force: true })
          return { status: 200, json: { database: name } }
        })
      if (request.method === 'POST' && name && path[5] === 'auth' && path[6] === 'tokens')
        return handle('token', request, response, async (): Promise<FakeTursoReply> => {
          if (!authorizePlatform(request)) return unauthorized()
          if (!databases.has(name)) return { status: 404, json: { error: 'database not found' } }
          return { status: 200, json: { jwt: databaseToken(name, url.searchParams.get('authorization') ?? 'full-access') } }
        })
    }

    if (path[0] === 'db' && path[1]) {
      const database = findByHostname(decodeURIComponent(path[1]))
      const endpoint = path.slice(2).join('/')
      if (!database) return sendJson(response, 404, { error: 'database not found' })
      if (request.method === 'POST' && endpoint === 'v1/upload')
        return handle('upload', request, response, async (): Promise<FakeTursoReply> => {
          if (!authorizeDatabase(request, database, true)) return unauthorized()
          const file = await readBody(request)
          const problem = describeUploadProblem(file)
          if (problem) return { status: 400, json: { error: problem } }
          database.filePath = join(directory, `${database.name}.sqlite`)
          await writeFile(database.filePath, file)
          const tamper = pendingTampering.shift()
          if (tamper) await queryUploadedDatabase(database, (client) => client.execute(tamper))
          return { status: 200 }
        })
      if (request.method === 'POST' && endpoint === 'v2/pipeline')
        return handle('pipeline', request, response, async (): Promise<FakeTursoReply> => {
          if (!authorizeDatabase(request, database, false)) return unauthorized()
          if (!database.filePath) return { status: 400, json: { error: 'database is empty' } }
          const body = JSON.parse((await readBody(request)).toString('utf8')) as {
            requests: Array<{ type: string; stmt?: { sql: string } }>
          }
          const results = await queryUploadedDatabase(database, async (client) => {
            const encoded: FakeTursoJson[] = []
            for (const step of body.requests) {
              if (step.type === 'close') {
                encoded.push({ type: 'ok', response: { type: 'close' } })
                continue
              }
              try {
                const result = await client.execute(step.stmt!.sql)
                encoded.push({
                  type: 'ok',
                  response: {
                    type: 'execute',
                    result: {
                      cols: result.columns.map((name) => ({ name, decltype: null })),
                      rows: result.rows.map((row) =>
                        Array.from(row, (value) => FakeTursoPipelineValueSchema.parse(value)),
                      ),
                      affected_row_count: result.rowsAffected,
                      last_insert_rowid: null,
                    },
                  },
                })
              } catch (error) {
                encoded.push({
                  type: 'error',
                  error: { message: error instanceof Error ? error.message : 'error', code: 'SQLITE_ERROR' },
                })
              }
            }
            return encoded
          })
          return { status: 200, json: { baton: null, base_url: null, results } }
        })
      if (request.method === 'GET' && endpoint === 'dump')
        return handle('dump', request, response, async (): Promise<FakeTursoReply> => {
          if (!authorizeDatabase(request, database, false)) return unauthorized()
          if (!database.filePath) return { status: 400, json: { error: 'database is empty' } }
          return { status: 200, text: await queryUploadedDatabase(database, dumpSqliteDatabase) }
        })
    }
    sendJson(response, 404, { error: 'not found' })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  const url = `http://127.0.0.1:${port}`

  return {
    url,
    databases,
    requests,
    failNext(route: FakeTursoRoute, ...responses: FakeTursoFailure[]) {
      failures.set(route, [...(failures.get(route) ?? []), ...responses])
    },
    setUnavailable(value: boolean) {
      unavailable = value
    },
    /** A database the backup job must never touch. */
    addDatabase(name: string, group: string) {
      databases.set(name, {
        name,
        group,
        hostname: `${name}-${FAKE_TURSO_ORGANIZATION}.turso.test`,
        filePath: null,
      })
    },
    /** Change the next uploaded copy before the backup job verifies it. */
    tamperWithNextUpload(sql: string) {
      pendingTampering.push(sql)
    },
    async readUploadedFile(name: string) {
      const filePath = databases.get(name)?.filePath
      return filePath ? readFile(filePath) : null
    },
    destination(overrides: Partial<TursoBackupDestination> = {}) {
      return describeTursoBackupDestination({
        platformApiToken: FAKE_TURSO_PLATFORM_TOKEN,
        organization: FAKE_TURSO_ORGANIZATION,
        group: FAKE_TURSO_BACKUP_GROUP,
        retainedCopies: 3,
        platformApiUrl: url,
        databaseUrl: (hostname) => `${url}/db/${encodeURIComponent(hostname)}`,
        requestTimeoutMs: 5_000,
        retryDelayMs: 0,
        ...overrides,
      })
    },
    async close() {
      server.closeAllConnections()
      await new Promise<void>((resolve) => server.close(() => resolve()))
      await rm(directory, { recursive: true, force: true })
    },
  }
}

export type FakeTursoPlatform = Awaited<ReturnType<typeof startFakeTursoPlatform>>
