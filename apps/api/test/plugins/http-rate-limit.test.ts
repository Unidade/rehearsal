import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { afterEach, onTestFinished, test, vi } from 'vitest'
import { hashPassword } from 'better-auth/crypto'
import Fastify from 'fastify'
import FastifyRateLimit from '@fastify/rate-limit'
import { StatusCodes } from 'http-status-codes'
import {
  REHEARSAL_LIFECYCLE_STATE,
  ROOM_LIFECYCLE_STATE,
  USER_ROLE,
  type UserRole,
} from '@rehearsal/shared'
import { HttpErrorMessageResponseSchema } from '@rehearsal/shared/contracts/http-error'
import { account, session, user } from '../../src/db/auth.schema'
import { resolveFastifyTrustProxy } from '../../src/config/environment'
import errorHandlerPlugin from '../../src/plugins/app/zz-error-handler'
import { buildHttpRateLimitPluginOptions } from '../../src/transport/http-rate-limit'
import { seedTestRehearsal, seedTestRoom } from '../helpers/rehearsal-domain-fixtures'
import {
  buildRehearsalTestServer,
  seedAfterBootReconciliationCommit,
} from '../helpers/rehearsal-test-server'

type RehearsalTestApp = Awaited<ReturnType<typeof buildRehearsalTestServer>>['app']

const RATE_LIMIT_ENVIRONMENT_KEYS = [
  'API_RATE_LIMIT_AUTHENTICATED_PER_MINUTE',
  'API_RATE_LIMIT_ANONYMOUS_PER_MINUTE',
  'API_RATE_LIMIT_TYPED_STAKEHOLDER_TURNS_PER_MINUTE',
  'API_RATE_LIMIT_LIVE_ATTACHMENTS_PER_MINUTE',
  'API_RATE_LIMIT_INSTRUCTOR_PROVIDER_REQUESTS_PER_MINUTE',
  'API_RATE_LIMIT_SIGN_IN_ATTEMPTS_PER_MINUTE',
] as const

afterEach(() => {
  for (const key of RATE_LIMIT_ENVIRONMENT_KEYS) delete process.env[key]
  vi.restoreAllMocks()
})

async function buildRateLimitedTestServer(
  limits: Partial<Record<(typeof RATE_LIMIT_ENVIRONMENT_KEYS)[number], number>>,
) {
  for (const [key, value] of Object.entries(limits)) process.env[key] = String(value)
  const server = await buildRehearsalTestServer()
  onTestFinished(() => server.closeRehearsalTestServer())
  return server.app
}

async function seedSignedInUser(app: RehearsalTestApp, role: UserRole) {
  const id = randomUUID()
  const email = `${role}-${id}@example.com`
  const password = `${role}-rate-limit-password`
  const now = new Date()
  await seedAfterBootReconciliationCommit(async () => {
    await app.db.insert(user).values({
      id,
      name: role,
      email,
      emailVerified: true,
      role,
      createdAt: now,
      updatedAt: now,
    })
    await app.db.insert(account).values({
      id: randomUUID(),
      accountId: id,
      providerId: 'credential',
      userId: id,
      password: await hashPassword(password),
      createdAt: now,
      updatedAt: now,
    })
  })
  const signIn = await app.inject({
    method: 'POST',
    url: '/api/auth/sign-in/email',
    headers: { origin: 'http://localhost:5173' },
    payload: { email, password },
  })
  assert.equal(signIn.statusCode, StatusCodes.OK)
  const cookie = [signIn.headers['set-cookie'] ?? []]
    .flat()
    .map((value) => value.split(';')[0])
    .join('; ')
  return { id, cookie }
}

/** Counts once per minute window; `Date.now` moves the store's clock past it. */
function advanceRateLimitClockPastWindow() {
  const now = Date.now()
  vi.spyOn(Date, 'now').mockReturnValue(now + 61_000)
}

function assertRateLimitedResponse(response: Awaited<ReturnType<RehearsalTestApp['inject']>>) {
  assert.equal(response.statusCode, StatusCodes.TOO_MANY_REQUESTS)
  assert.match(response.headers['content-type'] ?? '', /application\/json/)
  assert.ok(Number(response.headers['retry-after']) > 0, 'Retry-After names the wait in seconds')
  const body = HttpErrorMessageResponseSchema.parse(response.json())
  assert.match(body.message, /too many requests/)
}

test('signed-in users are counted by identity, independently, and recover after the window', async () => {
  const app = await buildRateLimitedTestServer({ API_RATE_LIMIT_AUTHENTICATED_PER_MINUTE: 3 })
  const first = await seedSignedInUser(app, USER_ROLE.STUDENT)
  const second = await seedSignedInUser(app, USER_ROLE.STUDENT)
  const listRehearsals = (cookie: string) =>
    app.inject({ method: 'GET', url: '/api/student/rehearsals', headers: { cookie } })

  for (let request = 0; request < 3; request++) {
    const response = await listRehearsals(first.cookie)
    assert.equal(response.statusCode, StatusCodes.OK)
    assert.equal(response.headers['x-ratelimit-limit'], '3')
  }
  assertRateLimitedResponse(await listRehearsals(first.cookie))
  // Same client address, different Student: a shared university network does
  // not share a budget.
  assert.equal((await listRehearsals(second.cookie)).statusCode, StatusCodes.OK)

  advanceRateLimitClockPastWindow()
  assert.equal((await listRehearsals(first.cookie)).statusCode, StatusCodes.OK)
})

test('a refusal on a route with strict error schemas is a 429, never a serialization fault', async () => {
  const app = await buildRateLimitedTestServer({ API_RATE_LIMIT_AUTHENTICATED_PER_MINUTE: 1 })
  const student = await seedSignedInUser(app, USER_ROLE.STUDENT)
  const start = () =>
    app.inject({
      method: 'POST',
      url: `/api/rehearsals/${randomUUID()}/start`,
      headers: { cookie: student.cookie },
      payload: { initialInteractionMode: 'text' },
    })
  // The Start route serializes failures through the coded Rehearsal union.
  assert.equal((await start()).statusCode, StatusCodes.NOT_FOUND)
  assertRateLimitedResponse(await start())
})

test('provider policies count their own route only, per actor', async () => {
  const app = await buildRateLimitedTestServer({
    API_RATE_LIMIT_AUTHENTICATED_PER_MINUTE: 3,
    API_RATE_LIMIT_TYPED_STAKEHOLDER_TURNS_PER_MINUTE: 2,
    API_RATE_LIMIT_LIVE_ATTACHMENTS_PER_MINUTE: 2,
    API_RATE_LIMIT_INSTRUCTOR_PROVIDER_REQUESTS_PER_MINUTE: 2,
  })
  const instructor = await seedSignedInUser(app, USER_ROLE.INSTRUCTOR)
  const student = await seedSignedInUser(app, USER_ROLE.STUDENT)
  const otherStudent = await seedSignedInUser(app, USER_ROLE.STUDENT)
  const roomId = randomUUID()
  const rehearsalId = randomUUID()
  await seedAfterBootReconciliationCommit(async () => {
    await seedTestRoom(app.db, {
      id: roomId,
      instructorId: instructor.id,
      name: 'Rate-limited Room',
      lifecycleState: ROOM_LIFECYCLE_STATE.PUBLISHED,
      voiceEnabled: true,
    })
    await seedTestRehearsal(app.db, {
      id: rehearsalId,
      roomId,
      studentId: student.id,
      lifecycleState: REHEARSAL_LIFECYCLE_STATE.CONVERSING,
    })
  })

  const sendTypedTurn = (cookie: string) =>
    app.inject({
      method: 'POST',
      url: `/api/rehearsals/${rehearsalId}/messages`,
      headers: { cookie },
      payload: { message: 'Olá', clientMessageId: randomUUID() },
    })
  for (let request = 0; request < 2; request++)
    assert.notEqual((await sendTypedTurn(student.cookie)).statusCode, StatusCodes.TOO_MANY_REQUESTS)
  assertRateLimitedResponse(await sendTypedTurn(student.cookie))
  // Another Student's budget for the same route is untouched (their request is
  // refused for ownership instead).
  assert.notEqual((await sendTypedTurn(otherStudent.cookie)).statusCode, StatusCodes.TOO_MANY_REQUESTS)

  const attach = () =>
    app.inject({
      method: 'POST',
      url: `/api/rehearsals/${rehearsalId}/live-attachment`,
      headers: { cookie: student.cookie },
      payload: {},
    })
  // LiveKit is unconfigured in tests, so attachments answer 503; they still count.
  for (let request = 0; request < 2; request++)
    assert.equal((await attach()).statusCode, StatusCodes.SERVICE_UNAVAILABLE)
  assertRateLimitedResponse(await attach())

  const preview = () =>
    app.inject({
      method: 'POST',
      url: '/api/instructor/speech-profiles/unknown-profile/preview',
      headers: { cookie: instructor.cookie },
      payload: {},
    })
  for (let request = 0; request < 2; request++)
    assert.notEqual((await preview()).statusCode, StatusCodes.TOO_MANY_REQUESTS)
  assertRateLimitedResponse(await preview())

  // Five refused provider calls consumed none of the general budget of three.
  for (let request = 0; request < 3; request++) {
    const response = await app.inject({
      method: 'GET',
      url: '/api/student/rehearsals',
      headers: { cookie: student.cookie },
    })
    assert.equal(response.statusCode, StatusCodes.OK)
  }
})

test('health, worker, event-stream, auth and static requests are never throttled by API policies', async () => {
  const app = await buildRateLimitedTestServer({
    API_RATE_LIMIT_AUTHENTICATED_PER_MINUTE: 1,
    API_RATE_LIMIT_ANONYMOUS_PER_MINUTE: 1,
  })
  const student = await seedSignedInUser(app, USER_ROLE.STUDENT)
  for (let request = 0; request < 4; request++) {
    assert.equal((await app.inject({ method: 'GET', url: '/api/health' })).statusCode, StatusCodes.OK)
    assert.equal(
      (await app.inject({ method: 'GET', url: '/api/live-agent/session' })).statusCode,
      StatusCodes.UNAUTHORIZED,
    )
    // An unknown stream is refused before its headers; a refusal must never
    // become a 429 that stops `EventSource` from reconnecting.
    assert.equal(
      (
        await app.inject({
          method: 'GET',
          url: `/api/rehearsals/${randomUUID()}/events`,
          headers: { cookie: student.cookie },
        })
      ).statusCode,
      StatusCodes.NOT_FOUND,
    )
    assert.equal(
      (await app.inject({ method: 'GET', url: '/api/auth/get-session', headers: { cookie: student.cookie } }))
        .statusCode,
      StatusCodes.OK,
    )
    assert.equal(
      (await app.inject({ method: 'GET', url: '/', headers: { accept: 'text/html' } })).statusCode,
      StatusCodes.OK,
    )
  }
})

/** The plugin options alone, with the application's error handler. */
async function buildRateLimitTransportApp(options: { trustProxy?: string; anonymousPerMinute: number }) {
  const app = Fastify({ trustProxy: resolveFastifyTrustProxy(options.trustProxy) })
  app.decorate('config', {
    API_RATE_LIMIT_AUTHENTICATED_PER_MINUTE: 100,
    API_RATE_LIMIT_ANONYMOUS_PER_MINUTE: options.anonymousPerMinute,
  } as never)
  app.decorateRequest('actor')
  await app.register(errorHandlerPlugin)
  await app.register(FastifyRateLimit, buildHttpRateLimitPluginOptions(app))
  app.get('/api/probe', async () => ({ ok: true }))
  await app.ready()
  onTestFinished(() => app.close())
  return app
}

test('requests without an actor are counted per client address, normalizing IPv6 to its /64', async () => {
  const app = await buildRateLimitTransportApp({ anonymousPerMinute: 1 })
  const probe = (remoteAddress: string) => app.inject({ method: 'GET', url: '/api/probe', remoteAddress })
  assert.equal((await probe('203.0.113.10')).statusCode, StatusCodes.OK)
  assertRateLimitedResponse(await probe('203.0.113.10'))
  assert.equal((await probe('203.0.113.11')).statusCode, StatusCodes.OK)
  assert.equal((await probe('2001:db8::1')).statusCode, StatusCodes.OK)
  assert.equal((await probe('2001:db8::2')).statusCode, StatusCodes.TOO_MANY_REQUESTS)
})

test('forwarded client addresses count only behind a trusted proxy hop', async () => {
  const forward = (app: Awaited<ReturnType<typeof buildRateLimitTransportApp>>, forwardedFor: string) =>
    app.inject({
      method: 'GET',
      url: '/api/probe',
      remoteAddress: '172.18.0.5',
      headers: { 'x-forwarded-for': forwardedFor },
    })

  const direct = await buildRateLimitTransportApp({ anonymousPerMinute: 1 })
  assert.equal((await forward(direct, '198.51.100.1')).statusCode, StatusCodes.OK)
  // Untrusted: a client cannot pick a fresh bucket with a forged header.
  assert.equal((await forward(direct, '198.51.100.2')).statusCode, StatusCodes.TOO_MANY_REQUESTS)

  const proxied = await buildRateLimitTransportApp({ anonymousPerMinute: 1, trustProxy: '1' })
  assert.equal((await forward(proxied, '198.51.100.1')).statusCode, StatusCodes.OK)
  assert.equal((await forward(proxied, '198.51.100.2')).statusCode, StatusCodes.OK)
  assert.equal((await forward(proxied, '198.51.100.1')).statusCode, StatusCodes.TOO_MANY_REQUESTS)
  // Only the hop the proxy appended is believed, not the client's own prefix.
  assert.equal((await forward(proxied, '198.51.100.9, 198.51.100.2')).statusCode, StatusCodes.TOO_MANY_REQUESTS)
})

test('Better Auth limits sign-in per trusted client address, ignoring a client-sent address header', async () => {
  const app = await buildRateLimitedTestServer({ API_RATE_LIMIT_SIGN_IN_ATTEMPTS_PER_MINUTE: 2 })
  const email = `sign-in-${randomUUID()}@example.com`
  const signIn = (remoteAddress: string, forgedAddress: string) =>
    app.inject({
      method: 'POST',
      url: '/api/auth/sign-in/email',
      remoteAddress,
      headers: { origin: 'http://localhost:5173', 'x-rehearsal-client-address': forgedAddress },
      payload: { email, password: 'wrong-password' },
    })

  assert.equal((await signIn('203.0.113.20', '10.0.0.1')).statusCode, StatusCodes.UNAUTHORIZED)
  assert.equal((await signIn('203.0.113.20', '10.0.0.2')).statusCode, StatusCodes.UNAUTHORIZED)
  const refused = await signIn('203.0.113.20', '10.0.0.3')
  assert.equal(refused.statusCode, StatusCodes.TOO_MANY_REQUESTS)
  assert.ok(Number(refused.headers['retry-after']) > 0, 'the bridge exposes the standard Retry-After')
  HttpErrorMessageResponseSchema.parse(refused.json())
  // A classmate on another address is unaffected.
  assert.equal((await signIn('203.0.113.21', '10.0.0.3')).statusCode, StatusCodes.UNAUTHORIZED)
})

test('Better Auth records the address Fastify resolved on the session it creates', async () => {
  const app = await buildRateLimitedTestServer({})
  const student = await seedSignedInUser(app, USER_ROLE.STUDENT)
  const stored = await app.db.select({ ipAddress: session.ipAddress }).from(session).all()
  assert.ok(student.cookie)
  assert.ok(stored.length > 0)
  for (const row of stored) assert.equal(row.ipAddress, '127.0.0.1')
})
