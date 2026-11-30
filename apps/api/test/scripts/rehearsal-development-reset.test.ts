import {
  seedTestRoom,
  seedTestRehearsal,
} from '../helpers/rehearsal-domain-fixtures'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { onTestFinished, test } from 'vitest'
import { eq } from 'drizzle-orm'
import {
  REHEARSAL_LIFECYCLE_STATE,
  ROOM_LIFECYCLE_STATE,
} from '@rehearsal/shared'
import { user } from '../../src/db/auth.schema'
import { messages, rehearsals } from '../../src/db/domain.schema'
import { enterRoom } from '../../src/modules/rehearsals/rehearsal-entry.service'
import { listStudentRehearsals } from '../../src/modules/students/student-workspace.service'
import {
  assertRehearsalDevelopmentResetEnvironment,
  resetStudentRehearsalForDevelopment,
} from '../../scripts/rehearsal-development-reset'
import { expectDomainResultValue } from '../helpers/domain-result'
import {
  buildRehearsalTestServer,
  seedAfterBootReconciliationCommit,
} from '../helpers/rehearsal-test-server'

async function seedConversingRehearsal() {
  const server = await buildRehearsalTestServer()
  const { app } = server
  onTestFinished(() => server.closeRehearsalTestServer())

  const now = new Date()
  const instructorId = randomUUID()
  const studentId = randomUUID()
  const otherStudentId = randomUUID()
  const roomId = randomUUID()
  const rehearsalId = randomUUID()
  const studentEmail = `${studentId}@example.com`
  await seedAfterBootReconciliationCommit(async () => {
    await app.db.insert(user).values([
      {
        id: instructorId,
        name: 'Instructor',
        email: `${instructorId}@example.com`,
        emailVerified: true,
        role: 'instructor',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: studentId,
        name: 'Student',
        email: studentEmail,
        emailVerified: true,
        role: 'student',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: otherStudentId,
        name: 'Other',
        email: `${otherStudentId}@example.com`,
        emailVerified: true,
        role: 'student',
        createdAt: now,
        updatedAt: now,
      },
    ])
  })
  await seedTestRoom(app.db, {
    id: roomId,
    instructorId,
    name: 'Resettable room',
    invitationCode: 'reset-this-rehearsal',
    lifecycleState: ROOM_LIFECYCLE_STATE.PUBLISHED,
    dueAt: new Date(now.getTime() + 3_600_000),
    authoringTimezone: 'America/Sao_Paulo',
    conversationDurationSeconds: 900,
    publishedAt: now,
    lifecycleVersion: 1,
    createdAt: now,
    updatedAt: now,
  })
  await seedTestRehearsal(app.db, {
    id: rehearsalId,
    roomId,
    studentId,
    lifecycleState: REHEARSAL_LIFECYCLE_STATE.CONVERSING,
    readyAt: now,
    startedAt: now,
    createdAt: now,
    updatedAt: now,
  })
  await app.db.insert(messages).values({
    id: randomUUID(),
    rehearsalId,
    sequence: 1,
    modality: 'text',
    recordingSource: 'api',
    role: 'student',
    content: 'Evidence to delete',
    createdAt: now,
  })
  return {
    app,
    now,
    roomId,
    rehearsalId,
    studentId,
    studentEmail,
    otherStudentEmail: `${otherStudentId}@example.com`,
  }
}

test('development reset clears Student evidence and keeps the Room in a Ready state', async () => {
  const { app, roomId, rehearsalId, studentId, studentEmail } =
    await seedConversingRehearsal()

  const replacement = await resetStudentRehearsalForDevelopment(app.db, {
    studentEmail,
    rehearsalId,
  })
  assert.notEqual(replacement.rehearsalId, rehearsalId)
  assert.equal(replacement.studentId, studentId)
  assert.equal(
    await app.db
      .select()
      .from(rehearsals)
      .where(eq(rehearsals.id, rehearsalId))
      .get(),
    undefined,
  )
  const resetRehearsal = await app.db
    .select()
    .from(rehearsals)
    .where(eq(rehearsals.id, replacement.rehearsalId))
    .get()
  assert.equal(resetRehearsal?.lifecycleState, REHEARSAL_LIFECYCLE_STATE.READY)
  assert.equal(resetRehearsal?.startedAt, null)
  assert.equal(resetRehearsal?.completedAt, null)
  assert.equal(resetRehearsal?.lifecycleVersion, 1)
  assert.equal(
    await app.db
      .select()
      .from(messages)
      .where(eq(messages.rehearsalId, rehearsalId))
      .get(),
    undefined,
  )

  const cleanEntry = expectDomainResultValue(
    await enterRoom(app, studentId, 'reset-this-rehearsal'),
  )
  assert.equal(cleanEntry.rehearsal.id, replacement.rehearsalId)
  assert.equal(
    cleanEntry.rehearsal.lifecycleState,
    REHEARSAL_LIFECYCLE_STATE.READY,
  )
  assert.equal(cleanEntry.rehearsal.startedAt, null)
  assert.equal(cleanEntry.messages.length, 0)
  assert.equal((await listStudentRehearsals(app, studentId))[0]?.roomId, roomId)
})

test('development reset refuses another Student, an open live session, and non-development environments', async () => {
  const {
    app,
    roomId,
    rehearsalId,
    studentId,
    studentEmail,
    otherStudentEmail,
  } = await seedConversingRehearsal()

  await assert.rejects(
    resetStudentRehearsalForDevelopment(app.db, {
      studentEmail: otherStudentEmail,
      rehearsalId,
    }),
    /does not belong to/,
  )

  const claim = await app.liveAgentSessionRepository.claimProvisioning({
    rehearsalId,
    roomId,
    studentId,
    liveKitRoomName: `room-${rehearsalId}`,
  })
  assert.ok(claim.claimed)
  await app.liveAgentSessionRepository.markActive(
    claim.record.id,
    'test-dispatch',
  )
  await assert.rejects(
    resetStudentRehearsalForDevelopment(app.db, { studentEmail, rehearsalId }),
    /open live session/,
  )
  assert.ok(
    await app.db
      .select()
      .from(messages)
      .where(eq(messages.rehearsalId, rehearsalId))
      .get(),
    'a refused reset keeps the Evidence',
  )

  assert.throws(
    () => assertRehearsalDevelopmentResetEnvironment('production'),
    /NODE_ENV=development/,
  )
  assert.throws(
    () => assertRehearsalDevelopmentResetEnvironment(undefined),
    /NODE_ENV=development/,
  )
  assertRehearsalDevelopmentResetEnvironment('development')
})
