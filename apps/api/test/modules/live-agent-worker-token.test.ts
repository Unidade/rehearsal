import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { StatusCodes } from 'http-status-codes'
import { onTestFinished, test, vi } from 'vitest'
import {
  REHEARSAL_INITIAL_INTERACTION_MODE,
  REHEARSAL_LIFECYCLE_STATE,
  ROOM_LIFECYCLE_STATE,
} from '@rehearsal/shared'
import { user } from '../../src/db/auth.schema'
import { liveAgentSessions } from '../../src/db/domain.schema'
import {
  LIVE_AGENT_SESSION_TRANSCRIPT_FLUSH_GRACE_MS,
  LiveAgentSessionRepository,
} from '../../src/modules/live-agent/live-agent-session.repository'
import { seedTestRehearsal, seedTestRoom } from '../helpers/rehearsal-domain-fixtures'
import {
  buildRehearsalTestServer,
  seedAfterBootReconciliationCommit,
} from '../helpers/rehearsal-test-server'

const STARTED_AT = new Date('2026-08-22T12:00:00.000Z')

/** A Conversing voice Rehearsal started at `STARTED_AT`, under a controlled clock. */
async function seedConversingVoiceRehearsal(options: { conversationDurationSeconds: number; roomDueInMs: number }) {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(STARTED_AT)
  onTestFinished(() => {
    vi.useRealTimers()
  })
  const server = await buildRehearsalTestServer()
  onTestFinished(() => server.closeRehearsalTestServer())
  const { app } = server
  const instructorId = randomUUID()
  const studentId = randomUUID()
  const roomId = randomUUID()
  const rehearsalId = randomUUID()
  await seedAfterBootReconciliationCommit(async () => {
    await app.db.insert(user).values([
      { id: instructorId, name: 'Instructor', email: `${instructorId}@example.com`, emailVerified: true, role: 'instructor', createdAt: STARTED_AT, updatedAt: STARTED_AT },
      { id: studentId, name: 'Student', email: `${studentId}@example.com`, emailVerified: true, role: 'student', createdAt: STARTED_AT, updatedAt: STARTED_AT },
    ])
    await seedTestRoom(app.db, {
      id: roomId,
      instructorId,
      name: 'Worker token room',
      lifecycleState: ROOM_LIFECYCLE_STATE.PUBLISHED,
      dueAt: new Date(STARTED_AT.getTime() + options.roomDueInMs),
      conversationDurationSeconds: options.conversationDurationSeconds,
      publishedAt: STARTED_AT,
      lifecycleVersion: 1,
      voiceEnabled: true,
    })
    await seedTestRehearsal(app.db, {
      id: rehearsalId,
      roomId,
      studentId,
      readyAt: STARTED_AT,
      startedAt: STARTED_AT,
      lifecycleState: REHEARSAL_LIFECYCLE_STATE.CONVERSING,
      initialInteractionMode: REHEARSAL_INITIAL_INTERACTION_MODE.VOICE,
    })
  })
  const repository = new LiveAgentSessionRepository(app.db)
  const claim = await repository.claimProvisioning({
    rehearsalId,
    roomId,
    studentId,
    liveKitRoomName: `rehearsal-${rehearsalId}`,
  })
  if (!claim.claimed) assert.fail('expected the provisioning claim to be granted')
  return { app, repository, claim }
}

test('the worker token expires a bounded grace after the latest possible conversation end', async () => {
  const { repository, claim } = await seedConversingVoiceRehearsal({
    conversationDurationSeconds: 900,
    roomDueInMs: 3_600_000,
  })
  const expiresAt = STARTED_AT.getTime() + 900_000 + LIVE_AGENT_SESSION_TRANSCRIPT_FLUSH_GRACE_MS
  assert.equal(claim.record.expiresAt.getTime(), expiresAt)

  vi.setSystemTime(expiresAt - 1)
  assert.ok(await repository.resolve(claim.liveAgentSessionToken), 'still valid while transcripts may flush')
  vi.setSystemTime(expiresAt)
  assert.equal(await repository.resolve(claim.liveAgentSessionToken), null)
})

test('a conversation longer than two hours keeps its worker token until its end', async () => {
  const conversationDurationSeconds = 3 * 60 * 60
  const { repository, claim } = await seedConversingVoiceRehearsal({
    conversationDurationSeconds,
    roomDueInMs: 4 * 3_600_000,
  })
  vi.setSystemTime(STARTED_AT.getTime() + conversationDurationSeconds * 1000 - 60_000)
  assert.ok(await repository.resolve(claim.liveAgentSessionToken))
})

test('every worker route refuses a missing, unknown, revoked or expired token', async () => {
  const { app, claim } = await seedConversingVoiceRehearsal({
    conversationDurationSeconds: 900,
    roomDueInMs: 3_600_000,
  })
  const workerRoutes = [
    { method: 'GET', url: '/api/live-agent/session' },
    { method: 'POST', url: '/api/live-agent/session/messages', payload: {} },
    { method: 'POST', url: '/api/live-agent/session/runtime', payload: {} },
    { method: 'POST', url: '/api/live-agent/session/failure', payload: {} },
  ] as const
  const callEveryWorkerRoute = (authorization?: string) =>
    Promise.all(
      workerRoutes.map((route) =>
        app.inject({ ...route, headers: authorization ? { authorization } : {} }),
      ),
    )
  const assertEveryWorkerRouteRefused = async (authorization: string | undefined, label: string) => {
    for (const [index, response] of (await callEveryWorkerRoute(authorization)).entries())
      assert.equal(response.statusCode, StatusCodes.UNAUTHORIZED, `${label}: ${workerRoutes[index]!.url}`)
  }
  const bearer = `Bearer ${claim.liveAgentSessionToken}`

  // The valid token reaches the session context, so the refusals below are about the token.
  assert.equal((await app.inject({ ...workerRoutes[0], headers: { authorization: bearer } })).statusCode, StatusCodes.OK)

  await assertEveryWorkerRouteRefused(undefined, 'missing')
  await assertEveryWorkerRouteRefused('Basic abc', 'not a bearer token')
  await assertEveryWorkerRouteRefused(`Bearer ${randomUUID()}`, 'unknown')

  vi.setSystemTime(claim.record.expiresAt)
  await assertEveryWorkerRouteRefused(bearer, 'expired')

  vi.setSystemTime(STARTED_AT.getTime() + 60_000)
  await new LiveAgentSessionRepository(app.db).beginEndingCurrent(claim.record.rehearsalId)
  const revoked = await app.db.select().from(liveAgentSessions).where(eq(liveAgentSessions.id, claim.record.id)).get()
  assert.ok(revoked?.revokedAt, 'ending revokes the token')
  await assertEveryWorkerRouteRefused(bearer, 'revoked')
})
