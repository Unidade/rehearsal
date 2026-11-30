import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { onTestFinished, test } from 'vitest'
import { eq } from 'drizzle-orm'
import {
  ACTIVITY_TYPE,
  REHEARSAL_LIFECYCLE_STATE,
  ROOM_LIFECYCLE_STATE,
  STUDENT_REHEARSAL_STATUS,
} from '@rehearsal/shared'
import { user } from '../../src/db/auth.schema'
import { messages, activityResponses, rooms } from '../../src/db/domain.schema'
import { listStudentRehearsals } from '../../src/modules/students/student-workspace.service'
import {
  buildRehearsalTestServer,
  seedAfterBootReconciliationCommit,
} from '../helpers/rehearsal-test-server'
import {
  seedTestRoom,
  seedTestRehearsal,
} from '../helpers/rehearsal-domain-fixtures'

test('the Student workspace isolates Rehearsals and resolves statuses and Evidence counts', async () => {
  const server = await buildRehearsalTestServer()
  onTestFinished(() => server.closeRehearsalTestServer())
  const { app } = server
  const now = new Date(),
    past = new Date(now.getTime() - 60_000),
    earlier = new Date(now.getTime() - 120_000)
  const instructorId = randomUUID(),
    studentId = randomUUID(),
    otherStudentId = randomUUID()
  await seedAfterBootReconciliationCommit(async () => {
    for (const [id, role] of [
      [instructorId, 'instructor'],
      [studentId, 'student'],
      [otherStudentId, 'student'],
    ] as const) {
      await app.db
        .insert(user)
        .values({
          id,
          name: role,
          email: id + '@example.com',
          role,
          createdAt: earlier,
          updatedAt: earlier,
        })
        .run()
    }
  })
  const openRoomId = randomUUID(),
    expiredRoomId = randomUUID(),
    archivedRoomId = randomUUID(),
    activityId = randomUUID()
  await seedTestRoom(app.db, {
    id: openRoomId,
    instructorId,
    name: 'Aberta',
    activities: [
      {
        id: activityId,
        title: 'Listar requisitos',
        type: ACTIVITY_TYPE.FREE_TEXT,
        required: true,
        configuration: { prompt: 'Liste os requisitos' },
      },
    ],
  })
  await seedTestRoom(app.db, {
    id: expiredRoomId,
    instructorId,
    name: 'Expirada',
    dueAt: past,
    publishedAt: earlier,
  })
  await seedTestRoom(app.db, {
    id: archivedRoomId,
    instructorId,
    name: 'Arquivada',
    publishedAt: earlier,
  })
  const open = await seedTestRehearsal(app.db, {
    id: randomUUID(),
    roomId: openRoomId,
    studentId,
    lifecycleState: REHEARSAL_LIFECYCLE_STATE.CONVERSING,
    readyAt: now,
    startedAt: now,
  })
  await seedTestRehearsal(app.db, {
    id: randomUUID(),
    roomId: expiredRoomId,
    studentId,
    lifecycleState: REHEARSAL_LIFECYCLE_STATE.EXPIRED,
    readyAt: past,
    startedAt: past,
    expiredAt: past,
  })
  await seedTestRehearsal(app.db, {
    id: randomUUID(),
    roomId: archivedRoomId,
    studentId,
    lifecycleState: REHEARSAL_LIFECYCLE_STATE.ARCHIVED,
    readyAt: earlier,
    startedAt: earlier,
    archivedAt: past,
  })
  await app.db
    .update(rooms)
    .set({ lifecycleState: ROOM_LIFECYCLE_STATE.ARCHIVED, archivedAt: past })
    .where(eq(rooms.id, archivedRoomId))
    .run()
  const foreign = await seedTestRehearsal(app.db, {
    id: randomUUID(),
    roomId: openRoomId,
    studentId: otherStudentId,
    lifecycleState: REHEARSAL_LIFECYCLE_STATE.CONVERSING,
    readyAt: now,
    startedAt: now,
  })
  await app.db
    .insert(messages)
    .values([
      {
        id: randomUUID(),
        rehearsalId: open.id,
        sequence: 1,
        role: 'student',
        content: 'Olá',
        modality: 'text',
        recordingSource: 'api',
        createdAt: now,
      },
      {
        id: randomUUID(),
        rehearsalId: open.id,
        sequence: 2,
        role: 'stakeholder',
        content: 'Oi',
        modality: 'text',
        recordingSource: 'api',
        createdAt: now,
      },
      {
        id: randomUUID(),
        rehearsalId: foreign.id,
        sequence: 1,
        role: 'student',
        content: 'Outro Estudante',
        modality: 'text',
        recordingSource: 'api',
        createdAt: now,
      },
    ])
    .run()
  await app.db
    .insert(activityResponses)
    .values({
      id: randomUUID(),
      rehearsalId: open.id,
      activityId,
      textValue: 'Resposta',
      savedAt: now,
    })
    .run()
  const list = await listStudentRehearsals(app, studentId)
  assert.equal(list.length, 3)
  const byRoom = new Map(list.map((item) => [item.roomId, item]))
  assert.equal(
    byRoom.get(openRoomId)?.status,
    STUDENT_REHEARSAL_STATUS.IN_PROGRESS,
  )
  assert.equal(byRoom.get(openRoomId)?.messageCount, 1)
  assert.equal(byRoom.get(openRoomId)?.activityCount, 1)
  assert.equal(byRoom.get(openRoomId)?.activityResponseCount, 1)
  assert.equal(
    byRoom.get(expiredRoomId)?.status,
    STUDENT_REHEARSAL_STATUS.EXPIRED,
  )
  assert.equal(
    byRoom.get(archivedRoomId)?.status,
    STUDENT_REHEARSAL_STATUS.ARCHIVED,
  )
  assert.deepEqual(
    list.map((item) => item.roomId),
    [openRoomId, expiredRoomId, archivedRoomId],
  )
})
