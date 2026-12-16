import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createClient } from '@libsql/client'
import { hashPassword } from 'better-auth/crypto'
import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/libsql'
import { migrate } from 'drizzle-orm/libsql/migrator'
import { StatusCodes } from 'http-status-codes'
import { onTestFinished, test, vi } from 'vitest'
import {
  REHEARSAL_INITIAL_INTERACTION_MODE,
  REHEARSAL_LIFECYCLE_STATE,
  ROOM_LIFECYCLE_STATE,
} from '@rehearsal/shared'
import {
  REHEARSAL_LIFECYCLE_HTTP_ERROR_CODE,
  RehearsalLifecycleHttpErrorResponseSchema,
} from '@rehearsal/shared/contracts/rehearsal'
import { account, user } from '../../src/db/auth.schema'
import { createDatabase, type AppDatabase } from '../../src/db/database'
import { messages as rehearsalMessages, rehearsals } from '../../src/db/domain.schema'
import { enterRoom } from '../../src/modules/rehearsals/rehearsal-entry.service'
import { RehearsalStudentConversationAlreadyActiveError } from '../../src/modules/rehearsals/rehearsal-lifecycle'
import {
  finalizeRehearsal,
  startRehearsalConversation,
} from '../../src/modules/rehearsals/rehearsal.service'
import { provisionRehearsalCatalog } from '../../src/modules/rehearsal-assets/rehearsal-catalog.repository'
import { archiveRoom } from '../../src/modules/rooms/room.service'
import { expectDomainResultError, expectDomainResultValue } from '../helpers/domain-result'
import { seedTestRehearsal, seedTestRoom } from '../helpers/rehearsal-domain-fixtures'
import {
  buildRehearsalTestServer,
  seedAfterBootReconciliationCommit,
} from '../helpers/rehearsal-test-server'

type RehearsalTestApp = Awaited<ReturnType<typeof buildRehearsalTestServer>>['app']

const CONVERSATION_DURATION_SECONDS = 600
const TEXT_START = {
  initialInteractionMode: REHEARSAL_INITIAL_INTERACTION_MODE.TEXT,
  expectedLifecycleVersion: null,
}

async function buildSingleConversationTestApp(databasePath?: string) {
  const server = await buildRehearsalTestServer({ databasePath })
  onTestFinished(() => server.closeRehearsalTestServer())
  return server.app
}

async function seedUser(database: AppDatabase, role: 'instructor' | 'student', password?: string) {
  const id = randomUUID()
  const email = `${role}-${id}@example.com`
  const now = new Date()
  await database.insert(user).values({ id, name: role, email, emailVerified: true, role, createdAt: now, updatedAt: now })
  if (password)
    await database.insert(account).values({
      id: randomUUID(),
      accountId: id,
      providerId: 'credential',
      userId: id,
      password: await hashPassword(password),
      createdAt: now,
      updatedAt: now,
    })
  return { id, email }
}

async function seedPublishedRooms(database: AppDatabase, instructorId: string, count: number) {
  const now = new Date()
  const roomIds: string[] = []
  for (let index = 0; index < count; index++) {
    const roomId = randomUUID()
    await seedTestRoom(database, {
      id: roomId,
      instructorId,
      name: `Room ${index + 1}`,
      invitationCode: `single-${roomId}`,
      lifecycleState: ROOM_LIFECYCLE_STATE.PUBLISHED,
      dueAt: new Date(now.getTime() + 3_600_000),
      conversationDurationSeconds: CONVERSATION_DURATION_SECONDS,
      publishedAt: now,
      lifecycleVersion: 1,
    })
    roomIds.push(roomId)
  }
  return roomIds
}

/** One Instructor, `roomCount` Published Rooms, and Students each holding a Ready Rehearsal in every Room. */
async function seedReadyRehearsals(app: RehearsalTestApp, roomCount: number, studentCount = 1) {
  let instructorId = ''
  let roomIds: string[] = []
  const studentIds: string[] = []
  await seedAfterBootReconciliationCommit(async () => {
    instructorId = (await seedUser(app.db, 'instructor')).id
    roomIds = await seedPublishedRooms(app.db, instructorId, roomCount)
    for (let index = 0; index < studentCount; index++) studentIds.push((await seedUser(app.db, 'student')).id)
  })
  const rehearsalIdsByStudent = new Map<string, string[]>()
  for (const studentId of studentIds) {
    const ids: string[] = []
    for (const roomId of roomIds)
      ids.push(expectDomainResultValue(await enterRoom(app, studentId, `single-${roomId}`)).rehearsal.id)
    rehearsalIdsByStudent.set(studentId, ids)
  }
  return { instructorId, roomIds, studentIds, rehearsalIdsByStudent }
}

async function readRehearsalState(app: RehearsalTestApp, rehearsalId: string) {
  return (await app.db.select().from(rehearsals).where(eq(rehearsals.id, rehearsalId)).get())?.lifecycleState
}

test('concurrent Starts across Rooms leave exactly one conversation, and a retry of the winner is not a second one', async () => {
  const app = await buildSingleConversationTestApp()
  const { studentIds, rehearsalIdsByStudent } = await seedReadyRehearsals(app, 4)
  const studentId = studentIds[0]!
  const rehearsalIds = rehearsalIdsByStudent.get(studentId)!

  const outcomes = await Promise.all(
    rehearsalIds.map((rehearsalId) => startRehearsalConversation(app, rehearsalId, studentId, TEXT_START)),
  )
  const started = outcomes.flatMap((outcome, index) => (outcome.isOk() ? [rehearsalIds[index]!] : []))
  assert.equal(started.length, 1, 'exactly one Start wins')
  const winner = started[0]!
  for (const outcome of outcomes) {
    if (outcome.isOk()) continue
    assert.ok(outcome.error instanceof RehearsalStudentConversationAlreadyActiveError)
    assert.equal(outcome.error.activeRehearsalId, winner)
  }
  const states = await Promise.all(rehearsalIds.map((id) => readRehearsalState(app, id)))
  assert.deepEqual(
    states.filter((state) => state === REHEARSAL_LIFECYCLE_STATE.CONVERSING),
    [REHEARSAL_LIFECYCLE_STATE.CONVERSING],
  )

  // A reconnecting device repeats Start on the conversation it already holds.
  const opening = await app.db.select().from(rehearsalMessages).where(eq(rehearsalMessages.rehearsalId, winner)).all()
  const resumed = expectDomainResultValue(await startRehearsalConversation(app, winner, studentId, TEXT_START))
  assert.equal(resumed.state, REHEARSAL_LIFECYCLE_STATE.CONVERSING)
  assert.equal(
    (await app.db.select().from(rehearsalMessages).where(eq(rehearsalMessages.rehearsalId, winner)).all()).length,
    opening.length,
    'a repeated Start writes no second opening message',
  )
})

test('another Student is unaffected and the refusal is a coded 409 naming the active Rehearsal', async () => {
  const app = await buildSingleConversationTestApp()
  let student = { id: '', email: '' }
  let classmate = ''
  let roomIds: string[] = []
  await seedAfterBootReconciliationCommit(async () => {
    const instructorId = (await seedUser(app.db, 'instructor')).id
    roomIds = await seedPublishedRooms(app.db, instructorId, 2)
    student = await seedUser(app.db, 'student', 'single-conversation-password')
    classmate = (await seedUser(app.db, 'student')).id
  })
  const [first, second] = await Promise.all(
    roomIds.map(async (roomId) => expectDomainResultValue(await enterRoom(app, student.id, `single-${roomId}`)).rehearsal.id),
  )
  const classmateRehearsal = expectDomainResultValue(await enterRoom(app, classmate, `single-${roomIds[0]}`)).rehearsal.id
  expectDomainResultValue(await startRehearsalConversation(app, first!, student.id, TEXT_START))
  expectDomainResultValue(await startRehearsalConversation(app, classmateRehearsal, classmate, TEXT_START))

  const signIn = await app.inject({
    method: 'POST',
    url: '/api/auth/sign-in/email',
    headers: { origin: 'http://localhost:5173' },
    payload: { email: student.email, password: 'single-conversation-password' },
  })
  assert.equal(signIn.statusCode, StatusCodes.OK)
  const cookie = [signIn.headers['set-cookie'] ?? []].flat().map((value) => value.split(';')[0]).join('; ')
  const refused = await app.inject({
    method: 'POST',
    url: `/api/rehearsals/${second}/start`,
    headers: { cookie },
    payload: { initialInteractionMode: REHEARSAL_INITIAL_INTERACTION_MODE.VOICE },
  })
  assert.equal(refused.statusCode, StatusCodes.CONFLICT)
  assert.deepEqual(RehearsalLifecycleHttpErrorResponseSchema.parse(refused.json()), {
    code: REHEARSAL_LIFECYCLE_HTTP_ERROR_CODE.STUDENT_CONVERSATION_ALREADY_ACTIVE,
    message: 'another of your Rehearsals is still in conversation',
    details: { activeRehearsalId: first },
  })
  assert.equal(await readRehearsalState(app, second!), REHEARSAL_LIFECYCLE_STATE.READY)
})

test('an elapsed conversation clock releases the Student and is materialized, keeping its transcript', async () => {
  const app = await buildSingleConversationTestApp()
  const { studentIds, rehearsalIdsByStudent } = await seedReadyRehearsals(app, 2)
  const studentId = studentIds[0]!
  const [first, second] = rehearsalIdsByStudent.get(studentId)!
  expectDomainResultValue(await startRehearsalConversation(app, first!, studentId, TEXT_START))
  const transcript = await app.db.select().from(rehearsalMessages).where(eq(rehearsalMessages.rehearsalId, first!)).all()
  assert.ok(transcript.length > 0, 'the text Start wrote the opening message')

  vi.useFakeTimers({ toFake: ['Date'] })
  onTestFinished(() => {
    vi.useRealTimers()
  })
  vi.setSystemTime(new Date(Date.now() + (CONVERSATION_DURATION_SECONDS + 5) * 1000))

  expectDomainResultValue(await startRehearsalConversation(app, second!, studentId, TEXT_START))
  assert.equal(await readRehearsalState(app, first!), REHEARSAL_LIFECYCLE_STATE.COMPLETING)
  assert.deepEqual(
    await app.db.select().from(rehearsalMessages).where(eq(rehearsalMessages.rehearsalId, first!)).all(),
    transcript,
  )
})

test('finalizing or archiving the active conversation releases the Student', async () => {
  const app = await buildSingleConversationTestApp()
  const { studentIds, roomIds, rehearsalIdsByStudent } = await seedReadyRehearsals(app, 3)
  const studentId = studentIds[0]!
  const [first, second, third] = rehearsalIdsByStudent.get(studentId)!

  expectDomainResultValue(await startRehearsalConversation(app, first!, studentId, TEXT_START))
  expectDomainResultError(
    await startRehearsalConversation(app, second!, studentId, TEXT_START),
    RehearsalStudentConversationAlreadyActiveError,
  )
  expectDomainResultValue(
    await finalizeRehearsal(app, first!, studentId, { confirmConversationEnd: true, answers: [] }),
  )
  assert.equal(await readRehearsalState(app, first!), REHEARSAL_LIFECYCLE_STATE.COMPLETED)

  expectDomainResultValue(await startRehearsalConversation(app, second!, studentId, TEXT_START))
  expectDomainResultValue(await archiveRoom(app, roomIds[1]!))
  assert.equal(await readRehearsalState(app, second!), REHEARSAL_LIFECYCLE_STATE.ARCHIVED)
  expectDomainResultValue(await startRehearsalConversation(app, third!, studentId, TEXT_START))
})

test('the database refuses a second conversation even when a writer skips the domain check', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'rehearsal-single-conversation-'))
  onTestFinished(() => rmSync(directory, { recursive: true, force: true }))
  const databasePath = join(directory, 'rehearsal.sqlite')
  const app = await buildSingleConversationTestApp(databasePath)
  const { studentIds, rehearsalIdsByStudent } = await seedReadyRehearsals(app, 2, 2)
  const [student, classmate] = studentIds as [string, string]
  expectDomainResultValue(await startRehearsalConversation(app, rehearsalIdsByStudent.get(student)![0]!, student, TEXT_START))

  // A separate connection, outside the API's writer queue and domain code.
  const { client, db } = await createDatabase(databasePath)
  onTestFinished(() => client.close())
  const bypass = (rehearsalId: string) =>
    db
      .update(rehearsals)
      .set({
        lifecycleState: REHEARSAL_LIFECYCLE_STATE.CONVERSING,
        startedAt: new Date(),
        initialInteractionMode: REHEARSAL_INITIAL_INTERACTION_MODE.TEXT,
        lifecycleVersion: 2,
      })
      .where(eq(rehearsals.id, rehearsalId))
      .run()
  await assert.rejects(bypass(rehearsalIdsByStudent.get(student)![1]!), (error: Error) =>
    `${error.message} ${String((error as { cause?: Error }).cause?.message)}`.includes('ENSAIO_CONVERSA_ATIVA_DUPLICADA'),
  )
  await bypass(rehearsalIdsByStudent.get(classmate)![0]!)
})

test('the migration keeps existing conflicting conversations untouched and guards new ones', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'rehearsal-single-conversation-upgrade-'))
  onTestFinished(() => rmSync(directory, { recursive: true, force: true }))
  const currentMigrations = new URL('../../drizzle', import.meta.url).pathname
  const previousMigrations = join(directory, 'drizzle')
  cpSync(currentMigrations, previousMigrations, { recursive: true })
  const journalPath = join(previousMigrations, 'meta', '_journal.json')
  const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as { entries: { tag: string }[] }
  journal.entries = journal.entries.filter((entry) => entry.tag !== '0003_single_active_conversation')
  writeFileSync(journalPath, JSON.stringify(journal))

  const databasePath = join(directory, 'rehearsal.sqlite')
  const previous = createClient({ url: `file:${databasePath}` })
  await migrate(drizzle(previous), { migrationsFolder: previousMigrations })
  previous.close()

  // A database written before the guard may already hold two conversations.
  const { client, db } = await createDatabase(databasePath)
  onTestFinished(() => client.close())
  mkdirSync(join(directory, 'media'))
  await provisionRehearsalCatalog(db, join(directory, 'media'))
  const instructor = await seedUser(db, 'instructor')
  const student = await seedUser(db, 'student')
  const roomIds = await seedPublishedRooms(db, instructor.id, 3)
  const legacyIds = [randomUUID(), randomUUID()]
  for (const [index, rehearsalId] of legacyIds.entries())
    await seedTestRehearsal(db, {
      id: rehearsalId,
      roomId: roomIds[index]!,
      studentId: student.id,
      lifecycleState: REHEARSAL_LIFECYCLE_STATE.CONVERSING,
    })
  const readyId = randomUUID()
  await seedTestRehearsal(db, { id: readyId, roomId: roomIds[2]!, studentId: student.id })

  await migrate(drizzle(client), { migrationsFolder: currentMigrations })

  for (const rehearsalId of legacyIds)
    assert.equal(
      (await db.select().from(rehearsals).where(eq(rehearsals.id, rehearsalId)).get())?.lifecycleState,
      REHEARSAL_LIFECYCLE_STATE.CONVERSING,
    )
  await assert.rejects(
    db
      .update(rehearsals)
      .set({
        lifecycleState: REHEARSAL_LIFECYCLE_STATE.CONVERSING,
        startedAt: new Date(),
        initialInteractionMode: REHEARSAL_INITIAL_INTERACTION_MODE.TEXT,
        lifecycleVersion: 2,
      })
      .where(eq(rehearsals.id, readyId))
      .run(),
  )
  const integrity = await client.execute('PRAGMA integrity_check')
  assert.equal(integrity.rows[0]?.[0], 'ok')
})
