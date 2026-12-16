import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { hashPassword } from 'better-auth/crypto'
import { eq } from 'drizzle-orm'
import type { InjectOptions } from 'fastify'
import { StatusCodes } from 'http-status-codes'
import { onTestFinished, test } from 'vitest'
import {
  ACTIVITY_TYPE,
  REHEARSAL_INITIAL_INTERACTION_MODE,
  REHEARSAL_LIFECYCLE_STATE,
  ROOM_LIFECYCLE_STATE,
  type UserRole,
  USER_ROLE,
} from '@rehearsal/shared'
import { account, user } from '../../src/db/auth.schema'
import { activityResponses, messages, rehearsals, rooms } from '../../src/db/domain.schema'
import { seedTestRehearsal, seedTestRoom } from '../helpers/rehearsal-domain-fixtures'
import {
  buildRehearsalTestServer,
  seedAfterBootReconciliationCommit,
} from '../helpers/rehearsal-test-server'

type RehearsalTestApp = Awaited<ReturnType<typeof buildRehearsalTestServer>>['app']

const CROSS_ACTOR_REFUSAL_STATUSES = new Set<number>([StatusCodes.FORBIDDEN, StatusCodes.NOT_FOUND])

async function seedSignedInUser(app: RehearsalTestApp, role: UserRole) {
  const id = randomUUID()
  const email = `${role}-${id}@example.com`
  const password = `${role}-cross-actor-password`
  const now = new Date()
  await seedAfterBootReconciliationCommit(async () => {
    await app.db.insert(user).values({ id, name: role, email, emailVerified: true, role, createdAt: now, updatedAt: now })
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
  const cookie = [signIn.headers['set-cookie'] ?? []].flat().map((value) => value.split(';')[0]).join('; ')
  return { id, cookie }
}

/**
 * Instructor A owns a Published Room with an Activity; Student A converses
 * there and has answered it. Instructor B owns another Published Room that
 * Student B has entered. Every actor is signed in through Better Auth.
 */
async function seedTwoClassrooms() {
  const server = await buildRehearsalTestServer()
  onTestFinished(() => server.closeRehearsalTestServer())
  const { app } = server
  const instructorA = await seedSignedInUser(app, USER_ROLE.INSTRUCTOR)
  const instructorB = await seedSignedInUser(app, USER_ROLE.INSTRUCTOR)
  const studentA = await seedSignedInUser(app, USER_ROLE.STUDENT)
  const studentB = await seedSignedInUser(app, USER_ROLE.STUDENT)
  const roomA = randomUUID()
  const roomB = randomUUID()
  const activityA = randomUUID()
  const rehearsalA = randomUUID()
  const rehearsalB = randomUUID()
  const responseA = randomUUID()
  await seedAfterBootReconciliationCommit(async () => {
    await seedTestRoom(app.db, {
      id: roomA,
      instructorId: instructorA.id,
      name: 'Room A',
      invitationCode: `room-a-${roomA}`,
      lifecycleState: ROOM_LIFECYCLE_STATE.PUBLISHED,
      voiceEnabled: true,
      activities: [
        {
          id: activityA,
          title: 'Listar requisitos',
          type: ACTIVITY_TYPE.FREE_TEXT,
          required: false,
          configuration: { prompt: 'Liste os requisitos' },
        },
      ],
    })
    await seedTestRoom(app.db, {
      id: roomB,
      instructorId: instructorB.id,
      name: 'Room B',
      invitationCode: `room-b-${roomB}`,
      lifecycleState: ROOM_LIFECYCLE_STATE.PUBLISHED,
    })
    await seedTestRehearsal(app.db, {
      id: rehearsalA,
      roomId: roomA,
      studentId: studentA.id,
      lifecycleState: REHEARSAL_LIFECYCLE_STATE.CONVERSING,
      initialInteractionMode: REHEARSAL_INITIAL_INTERACTION_MODE.TEXT,
    })
    await seedTestRehearsal(app.db, { id: rehearsalB, roomId: roomB, studentId: studentB.id })
    await app.db
      .insert(activityResponses)
      .values({ id: responseA, rehearsalId: rehearsalA, activityId: activityA, textValue: 'Resposta de A', savedAt: new Date() })
      .run()
  })
  return { app, instructorA, instructorB, studentA, studentB, roomA, roomB, rehearsalA, rehearsalB, responseA }
}

async function captureRehearsalEvidence(app: RehearsalTestApp, rehearsalId: string) {
  return {
    rehearsal: await app.db.select().from(rehearsals).where(eq(rehearsals.id, rehearsalId)).get(),
    messages: await app.db.select().from(messages).where(eq(messages.rehearsalId, rehearsalId)).all(),
    responses: await app.db.select().from(activityResponses).where(eq(activityResponses.rehearsalId, rehearsalId)).all(),
  }
}

async function assertCrossActorRefusal(app: RehearsalTestApp, cookie: string, request: InjectOptions, secrets: string[]) {
  const response = await app.inject({ ...request, headers: { ...request.headers, cookie } })
  assert.ok(
    CROSS_ACTOR_REFUSAL_STATUSES.has(response.statusCode),
    `${request.method} ${request.url} answered ${response.statusCode}`,
  )
  for (const secret of secrets)
    assert.ok(!response.body.includes(secret), `${request.method} ${request.url} leaked ${secret}`)
}

test("a Student cannot read or change another Student's Rehearsal through any Student route", async () => {
  const fixture = await seedTwoClassrooms()
  const { app, studentB, rehearsalA, roomA } = fixture
  const before = await captureRehearsalEvidence(app, rehearsalA)
  const secrets = ['Resposta de A', `room-a-${roomA}`]

  const studentRoutes: InjectOptions[] = [
    { method: 'POST', url: '/api/rehearsals/entry', payload: { key: rehearsalA } },
    { method: 'GET', url: `/api/rehearsals/${rehearsalA}/clock` },
    { method: 'GET', url: `/api/rehearsals/${rehearsalA}/events` },
    { method: 'GET', url: `/api/rehearsals/${rehearsalA}/activity-responses` },
    {
      method: 'POST',
      url: `/api/rehearsals/${rehearsalA}/start`,
      payload: { initialInteractionMode: REHEARSAL_INITIAL_INTERACTION_MODE.TEXT },
    },
    {
      method: 'POST',
      url: `/api/rehearsals/${rehearsalA}/messages`,
      payload: { message: 'Mensagem de outra pessoa', clientMessageId: randomUUID() },
    },
    { method: 'POST', url: `/api/rehearsals/${rehearsalA}/live-attachment`, payload: {} },
    {
      method: 'POST',
      url: `/api/rehearsals/${rehearsalA}/finalization`,
      payload: { confirmConversationEnd: true, answers: [] },
    },
  ]
  for (const request of studentRoutes) await assertCrossActorRefusal(app, studentB.cookie, request, secrets)

  const own = await app.inject({ method: 'GET', url: '/api/student/rehearsals', headers: { cookie: studentB.cookie } })
  assert.equal(own.statusCode, StatusCodes.OK)
  assert.ok(!own.body.includes(rehearsalA))
  assert.deepEqual(await captureRehearsalEvidence(app, rehearsalA), before)
})

test("an Instructor cannot read, review or change another Instructor's Room or its Evidence", async () => {
  const fixture = await seedTwoClassrooms()
  const { app, instructorB, roomA, roomB, rehearsalA, responseA } = fixture
  const before = await captureRehearsalEvidence(app, rehearsalA)
  const roomBefore = await app.db.select().from(rooms).where(eq(rooms.id, roomA)).get()
  const secrets = ['Resposta de A', `room-a-${roomA}`]
  const futureDueAt = new Date(Date.now() + 7 * 86_400_000).toISOString()

  const instructorRoutes: InjectOptions[] = [
    { method: 'GET', url: `/api/rooms/${roomA}` },
    { method: 'GET', url: `/api/instructor/scenarios/${roomA}` },
    { method: 'GET', url: `/api/instructor/rooms/${roomA}/evidence` },
    {
      method: 'PUT',
      url: `/api/instructor/rooms/${roomA}/rehearsals/${rehearsalA}/review`,
      payload: { strengths: 'Revisão indevida' },
    },
    {
      method: 'PUT',
      url: `/api/instructor/rooms/${roomA}/activity-responses/${responseA}/review`,
      payload: { judgment: 'correct', expectedRevision: 1 },
    },
    // Reaching another Room's Evidence through a Room the Instructor owns.
    {
      method: 'PUT',
      url: `/api/instructor/rooms/${roomB}/rehearsals/${rehearsalA}/review`,
      payload: { strengths: 'Revisão indevida' },
    },
    {
      method: 'PUT',
      url: `/api/instructor/rooms/${roomB}/activity-responses/${responseA}/review`,
      payload: { judgment: 'correct', expectedRevision: 1 },
    },
    { method: 'POST', url: `/api/rooms/${roomA}/due-date-extensions`, payload: { dueAt: futureDueAt } },
    { method: 'POST', url: `/api/rooms/${roomA}/duplicates` },
    { method: 'POST', url: `/api/rooms/${roomA}/archival` },
    { method: 'DELETE', url: `/api/rooms/${roomA}`, payload: { confirmPermanentDataLoss: true } },
  ]
  for (const request of instructorRoutes) await assertCrossActorRefusal(app, instructorB.cookie, request, secrets)

  const ownEvidence = await app.inject({
    method: 'GET',
    url: `/api/instructor/rooms/${roomB}/evidence`,
    headers: { cookie: instructorB.cookie },
  })
  assert.equal(ownEvidence.statusCode, StatusCodes.OK)
  assert.ok(!ownEvidence.body.includes(rehearsalA))
  const ownRooms = await app.inject({ method: 'GET', url: '/api/rooms', headers: { cookie: instructorB.cookie } })
  assert.ok(!ownRooms.body.includes(roomA))

  assert.deepEqual(await captureRehearsalEvidence(app, rehearsalA), before)
  assert.deepEqual(await app.db.select().from(rooms).where(eq(rooms.id, roomA)).get(), roomBefore)
})

test('a Student sees only a redacted view of their own Room and cannot use Instructor routes on it', async () => {
  const fixture = await seedTwoClassrooms()
  const { app, studentA, roomA, roomB, rehearsalA, responseA } = fixture
  const before = await captureRehearsalEvidence(app, rehearsalA)

  const member = await app.inject({ method: 'GET', url: `/api/rooms/${roomA}`, headers: { cookie: studentA.cookie } })
  assert.equal(member.statusCode, StatusCodes.OK)
  assert.equal(member.json().invitationCode, null)
  assert.deepEqual(member.json().allowedCommands, [])

  const instructorRoutes: InjectOptions[] = [
    { method: 'GET', url: `/api/rooms/${roomB}` },
    { method: 'GET', url: `/api/instructor/rooms/${roomA}/evidence` },
    {
      method: 'PUT',
      url: `/api/instructor/rooms/${roomA}/rehearsals/${rehearsalA}/review`,
      payload: { strengths: 'Autoavaliação indevida' },
    },
    {
      method: 'PUT',
      url: `/api/instructor/rooms/${roomA}/activity-responses/${responseA}/review`,
      payload: { judgment: 'correct', expectedRevision: 1 },
    },
    { method: 'POST', url: `/api/rooms/${roomA}/archival` },
  ]
  for (const request of instructorRoutes) await assertCrossActorRefusal(app, studentA.cookie, request, [])
  assert.deepEqual(await captureRehearsalEvidence(app, rehearsalA), before)
})
