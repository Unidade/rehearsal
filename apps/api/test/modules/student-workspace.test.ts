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
import {
  messages,
  activityResponses,
  rehearsalReviews,
  rooms,
} from '../../src/db/domain.schema'
import {
  listStudentRehearsals,
  resolveStudentRehearsalStatus,
} from '../../src/modules/students/student-workspace.service'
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
    STUDENT_REHEARSAL_STATUS.CONVERSATION_IN_PROGRESS,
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

test('the Student dashboard status follows the read-only reason, the phase, and the Evidence', () => {
  const resolve = (
    input: Partial<Parameters<typeof resolveStudentRehearsalStatus>[0]>,
  ) =>
    resolveStudentRehearsalStatus({
      roomLifecycleState: ROOM_LIFECYCLE_STATE.PUBLISHED,
      rehearsalLifecycleState: REHEARSAL_LIFECYCLE_STATE.CONVERSING,
      studentMessageCount: 0,
      missingRequiredActivityResponseCount: 0,
      ...input,
    })
  assert.equal(
    resolve({ rehearsalLifecycleState: REHEARSAL_LIFECYCLE_STATE.READY }),
    STUDENT_REHEARSAL_STATUS.AWAITING_FIRST_STUDENT_MESSAGE,
  )
  assert.equal(
    resolve({}),
    STUDENT_REHEARSAL_STATUS.AWAITING_FIRST_STUDENT_MESSAGE,
  )
  assert.equal(
    resolve({ studentMessageCount: 2 }),
    STUDENT_REHEARSAL_STATUS.CONVERSATION_IN_PROGRESS,
  )
  assert.equal(
    resolve({
      rehearsalLifecycleState: REHEARSAL_LIFECYCLE_STATE.COMPLETING,
      missingRequiredActivityResponseCount: 1,
    }),
    STUDENT_REHEARSAL_STATUS.CONVERSATION_ENDED_ACTIVITY_RESPONSES_PENDING,
  )
  // An ended conversation ignores the message count: the Activities decide.
  assert.equal(
    resolve({
      rehearsalLifecycleState: REHEARSAL_LIFECYCLE_STATE.COMPLETING,
      studentMessageCount: 0,
    }),
    STUDENT_REHEARSAL_STATUS.CONVERSATION_ENDED_READY_TO_FINALIZE,
  )
  assert.equal(
    resolve({
      rehearsalLifecycleState: REHEARSAL_LIFECYCLE_STATE.COMPLETED,
      missingRequiredActivityResponseCount: 1,
    }),
    STUDENT_REHEARSAL_STATUS.COMPLETED,
  )
  assert.equal(
    resolve({ rehearsalLifecycleState: REHEARSAL_LIFECYCLE_STATE.EXPIRED }),
    STUDENT_REHEARSAL_STATUS.EXPIRED,
  )
  // Room archival wins over every Rehearsal phase, as on Room entry.
  for (const rehearsalLifecycleState of [
    REHEARSAL_LIFECYCLE_STATE.CONVERSING,
    REHEARSAL_LIFECYCLE_STATE.COMPLETED,
    REHEARSAL_LIFECYCLE_STATE.ARCHIVED,
  ])
    assert.equal(
      resolve({
        roomLifecycleState: ROOM_LIFECYCLE_STATE.ARCHIVED,
        rehearsalLifecycleState,
        studentMessageCount: 3,
      }),
      STUDENT_REHEARSAL_STATUS.ARCHIVED,
    )
})

test('the Student dashboard projects elapsed conversation time and withholds feedback until read-only', async () => {
  const server = await buildRehearsalTestServer()
  onTestFinished(() => server.closeRehearsalTestServer())
  const { app } = server
  const now = new Date(),
    earlier = new Date(now.getTime() - 30 * 60_000)
  const instructorId = randomUUID(),
    studentId = randomUUID()
  await seedAfterBootReconciliationCommit(async () => {
    for (const [id, role] of [
      [instructorId, 'instructor'],
      [studentId, 'student'],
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
  const seedRoomWithRequiredActivity = async (name: string) => {
    const roomId = randomUUID(),
      activityId = randomUUID()
    await seedTestRoom(app.db, {
      id: roomId,
      instructorId,
      name,
      publishedAt: earlier,
      conversationDurationSeconds: 60,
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
    return { roomId, activityId }
  }
  const readyRoom = await seedRoomWithRequiredActivity('Pronta')
  const elapsedRoom = await seedRoomWithRequiredActivity('Tempo esgotado')
  const answeredRoom = await seedRoomWithRequiredActivity('Respondida')
  const completedRoomId = randomUUID()
  await seedTestRoom(app.db, {
    id: completedRoomId,
    instructorId,
    name: 'Concluída',
    publishedAt: earlier,
  })

  await seedTestRehearsal(app.db, {
    id: randomUUID(),
    roomId: readyRoom.roomId,
    studentId,
    readyAt: now,
  })
  // Persisted as Conversing, but its 60-second conversation ended long ago: the
  // dashboard reads the projected phase without waiting for reconciliation.
  const elapsed = await seedTestRehearsal(app.db, {
    id: randomUUID(),
    roomId: elapsedRoom.roomId,
    studentId,
    lifecycleState: REHEARSAL_LIFECYCLE_STATE.CONVERSING,
    readyAt: earlier,
    startedAt: earlier,
  })
  const answered = await seedTestRehearsal(app.db, {
    id: randomUUID(),
    roomId: answeredRoom.roomId,
    studentId,
    lifecycleState: REHEARSAL_LIFECYCLE_STATE.COMPLETING,
    readyAt: earlier,
    startedAt: earlier,
    conversationEndedAt: new Date(earlier.getTime() + 60_000),
  })
  const completed = await seedTestRehearsal(app.db, {
    id: randomUUID(),
    roomId: completedRoomId,
    studentId,
    lifecycleState: REHEARSAL_LIFECYCLE_STATE.COMPLETED,
    readyAt: earlier,
    startedAt: earlier,
    conversationEndedAt: new Date(earlier.getTime() + 60_000),
    completedAt: new Date(earlier.getTime() + 120_000),
  })
  await app.db
    .insert(activityResponses)
    .values({
      id: randomUUID(),
      rehearsalId: answered.id,
      activityId: answeredRoom.activityId,
      textValue: 'Resposta',
      savedAt: earlier,
    })
    .run()
  await app.db
    .insert(rehearsalReviews)
    .values(
      [elapsed.id, completed.id].map((rehearsalId) => ({
        rehearsalId,
        reviewerId: instructorId,
        strengths: 'Boa escuta',
        reviewedAt: now,
      })),
    )
    .run()

  const byRoom = new Map(
    (await listStudentRehearsals(app, studentId)).map((item) => [
      item.roomId,
      item,
    ]),
  )
  assert.equal(
    byRoom.get(readyRoom.roomId)?.status,
    STUDENT_REHEARSAL_STATUS.AWAITING_FIRST_STUDENT_MESSAGE,
  )
  assert.equal(
    byRoom.get(elapsedRoom.roomId)?.status,
    STUDENT_REHEARSAL_STATUS.CONVERSATION_ENDED_ACTIVITY_RESPONSES_PENDING,
  )
  assert.equal(byRoom.get(elapsedRoom.roomId)?.reviewedAt, null)
  assert.equal(
    byRoom.get(answeredRoom.roomId)?.status,
    STUDENT_REHEARSAL_STATUS.CONVERSATION_ENDED_READY_TO_FINALIZE,
  )
  assert.equal(byRoom.get(answeredRoom.roomId)?.activityResponseCount, 1)
  assert.equal(byRoom.get(answeredRoom.roomId)?.activityCount, 1)
  assert.equal(
    byRoom.get(completedRoomId)?.status,
    STUDENT_REHEARSAL_STATUS.COMPLETED,
  )
  assert.notEqual(byRoom.get(completedRoomId)?.reviewedAt, null)
})
