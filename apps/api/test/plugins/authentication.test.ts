import { stubStakeholderReplies } from '../helpers/deepseek'
import { seedTestRoom } from '../helpers/rehearsal-domain-fixtures'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { onTestFinished, test } from 'vitest'
import { hashPassword } from 'better-auth/crypto'
import { eq } from 'drizzle-orm'
import { account, session, user } from '../../src/db/auth.schema'
import {
  messages,
  rehearsals,
  roomActivities,
  roomExperienceConfigurations,
  roomStakeholders,
  rooms,
} from '../../src/db/domain.schema'
import {
  ACTIVITY_TYPE,
  REHEARSAL_LIFECYCLE_STATE,
  ROOM_LIFECYCLE_STATE,
  STAKEHOLDER_CONVERSATION_BEHAVIOR_PRESET,
} from '@rehearsal/shared'
import {
  buildRehearsalTestServer,
  seedAfterBootReconciliationCommit,
} from '../helpers/rehearsal-test-server'

test('host and origin headers cannot grant access', async () => {
  const server = await buildRehearsalTestServer()
  const { app } = server
  onTestFinished(() => server.closeRehearsalTestServer())

  const response = await app.inject({
    method: 'GET',
    url: '/api/rooms',
    headers: {
      host: 'admin.localhost',
      origin: 'http://admin.localhost',
    },
  })

  assert.equal(response.statusCode, 401)

  // Only `/api` is session-protected; a non-document miss elsewhere is a 404.
  const documentationLookalike = await app.inject({
    method: 'GET',
    url: '/documentation-private',
  })
  assert.equal(documentationLookalike.statusCode, 404)
})

test('sign-in and sign-out forward every Better Auth cookie separately and keep the origin check', async () => {
  const server = await buildRehearsalTestServer()
  const { app } = server
  onTestFinished(() => server.closeRehearsalTestServer())

  const id = randomUUID()
  const now = new Date()
  await seedAfterBootReconciliationCommit(async () => {
    await app.db.insert(user).values({
      id,
      name: 'Student',
      email: 'cookie-student@example.com',
      emailVerified: true,
      role: 'student',
      createdAt: now,
      updatedAt: now,
    })
    await app.db.insert(account).values({
      id: randomUUID(),
      accountId: id,
      providerId: 'credential',
      userId: id,
      password: await hashPassword('student-password'),
      createdAt: now,
      updatedAt: now,
    })
  })

  const signIn = await app.inject({
    method: 'POST',
    url: '/api/auth/sign-in/email',
    headers: { origin: 'http://localhost:5173' },
    payload: {
      email: 'cookie-student@example.com',
      password: 'student-password',
      rememberMe: false,
    },
  })
  assert.equal(signIn.statusCode, 200)
  const signInCookies = [signIn.headers['set-cookie'] ?? []].flat()
  assert.ok(
    signInCookies.length >= 2,
    `expected several cookies, got ${signInCookies.length}`,
  )
  for (const cookie of signInCookies) assert.match(cookie, /^[\w.-]+=[^,]*;/)
  const cookie = signInCookies.map((value) => value.split(';')[0]).join('; ')
  assert.equal(
    (
      await app.inject({
        method: 'GET',
        url: '/api/rooms',
        headers: { cookie },
      })
    ).statusCode,
    200,
  )

  // Better Auth checks the Origin of every cookie-bearing command against
  // PUBLIC_URL; removing CORS must not remove that check.
  const crossOriginSignOut = await app.inject({
    method: 'POST',
    url: '/api/auth/sign-out',
    headers: { cookie, origin: 'http://attacker.example' },
    payload: {},
  })
  assert.equal(crossOriginSignOut.statusCode, 403)
  assert.equal(crossOriginSignOut.headers['set-cookie'], undefined)
  assert.equal(
    (
      await app.inject({
        method: 'GET',
        url: '/api/rooms',
        headers: { cookie },
      })
    ).statusCode,
    200,
  )

  const signOut = await app.inject({
    method: 'POST',
    url: '/api/auth/sign-out',
    headers: { cookie, origin: 'http://localhost:5173' },
    payload: {},
  })
  assert.equal(signOut.statusCode, 200)
  const clearedCookies = [signOut.headers['set-cookie'] ?? []].flat()
  assert.ok(
    clearedCookies.length >= 2,
    `expected several cleared cookies, got ${clearedCookies.length}`,
  )
  for (const cleared of clearedCookies) assert.match(cleared, /Max-Age=0/)
  assert.equal(
    (
      await app.inject({
        method: 'GET',
        url: '/api/rooms',
        headers: { cookie },
      })
    ).statusCode,
    401,
  )
})

test('a valid session resolves the stored role', async () => {
  const server = await buildRehearsalTestServer()
  const { app } = server
  onTestFinished(() => server.closeRehearsalTestServer())

  const id = randomUUID()
  const roomId = randomUUID()
  const now = new Date()
  await seedAfterBootReconciliationCommit(async () => {
    await app.db.insert(user).values({
      id,
      name: 'Instructor',
      email: 'instructor@example.com',
      emailVerified: true,
      role: 'instructor',
      createdAt: now,
      updatedAt: now,
    })
    await seedTestRoom(app.db, {
      id: roomId,
      instructorId: id,
      name: 'Actor probe room',
      lifecycleState: ROOM_LIFECYCLE_STATE.DRAFT,
      createdAt: now,
      updatedAt: now,
    })
    await app.db.insert(account).values({
      id: randomUUID(),
      accountId: id,
      providerId: 'credential',
      userId: id,
      password: await hashPassword('correct-horse'),
      createdAt: now,
      updatedAt: now,
    })
  })
  const signIn = await app.inject({
    method: 'POST',
    url: '/api/auth/sign-in/email',
    headers: { host: 'localhost:3001', origin: 'http://localhost:5173' },
    payload: { email: 'instructor@example.com', password: 'correct-horse' },
  })
  assert.equal(signIn.statusCode, 200)
  const cookie = signIn.headers['set-cookie']
  assert.ok(cookie)

  const response = await app.inject({
    method: 'GET',
    url: '/api/rooms',
    headers: { cookie },
  })
  assert.equal(response.statusCode, 200)
  const visibleRooms = response.json()
  assert.equal(visibleRooms.length, 1)
  assert.equal(visibleRooms[0].instructorId, id)

  // The resolved role is the stored one: only an Instructor passes this gate.
  const instructorGate = await app.inject({
    method: 'POST',
    url: '/api/instructor/students',
    headers: { cookie },
    payload: {
      name: 'Provisioned by actor probe',
      email: 'actor-probe-student@example.com',
      password: 'student-password',
    },
  })
  assert.equal(instructorGate.statusCode, 201)

  await app.db
    .update(session)
    .set({
      createdAt: new Date(Date.now() - 60_000),
      expiresAt: new Date(Date.now() - 30_000),
    })
    .where(eq(session.userId, id))
  const expired = await app.inject({
    method: 'GET',
    url: '/api/rooms',
    headers: { cookie },
  })
  assert.equal(expired.statusCode, 401)
})

test('an instructor can create a complete scenario through the API', async () => {
  const server = await buildRehearsalTestServer()
  const { app } = server
  onTestFinished(() => server.closeRehearsalTestServer())

  const instructorId = randomUUID()
  const now = new Date()
  await seedAfterBootReconciliationCommit(async () => {
    await app.db.insert(user).values({
      id: instructorId,
      name: 'Instructor',
      email: 'scenario-owner@example.com',
      emailVerified: true,
      role: 'instructor',
      createdAt: now,
      updatedAt: now,
    })
    await app.db.insert(account).values({
      id: randomUUID(),
      accountId: instructorId,
      providerId: 'credential',
      userId: instructorId,
      password: await hashPassword('scenario-password'),
      createdAt: now,
      updatedAt: now,
    })
  })

  const signIn = await app.inject({
    method: 'POST',
    url: '/api/auth/sign-in/email',
    headers: { host: 'localhost:3001', origin: 'http://localhost:5173' },
    payload: {
      email: 'scenario-owner@example.com',
      password: 'scenario-password',
    },
  })
  const cookie = signIn.headers['set-cookie']
  assert.ok(cookie)

  const response = await app.inject({
    method: 'POST',
    url: '/api/instructor/scenarios',
    headers: { cookie },
    payload: {
      name: 'Interview rehearsal',
      stakeholder: {
        name: 'Ana, operations manager',
        description: 'Responsible for orders and inventory',
        systemPrompt:
          'Answer as the operations manager using only the supplied context.',
        firstMessage: 'Olá, podemos começar.',
        avatarAssetVersionId: 'stakeholder-01:v1',
        backgroundAssetVersionId: 'office-executive:v1',
        speechProfileId: 'male-pt-br',
        automaticFeedbackVisible: false,
      },
      activities: [],
    },
  })

  assert.equal(response.statusCode, 201)
  assert.deepEqual(response.json(), {
    id: response.json().id,
    invitationCode: response.json().invitationCode,
    lifecycleState: ROOM_LIFECYCLE_STATE.DRAFT,
  })
  assert.match(
    response.json().invitationCode,
    /^[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/,
  )
  const savedRoom = await app.db
    .select()
    .from(rooms)
    .where(eq(rooms.id, response.json().id))
    .get()
  const savedConfiguration = await app.db
    .select()
    .from(roomExperienceConfigurations)
    .where(eq(roomExperienceConfigurations.roomId, response.json().id))
    .get()
  assert.equal(savedRoom?.instructorId, instructorId)
  assert.equal(savedRoom?.conversationDurationSeconds, 600)
  assert.equal(savedRoom?.lifecycleState, ROOM_LIFECYCLE_STATE.DRAFT)
  assert.equal(savedConfiguration?.avatarAssetVersionId, 'stakeholder-01:v1')
  assert.equal(
    savedConfiguration?.backgroundAssetVersionId,
    'office-executive:v1',
  )

  const updated = await app.inject({
    method: 'PUT',
    url: `/api/instructor/scenarios/${response.json().id}`,
    headers: { cookie },
    payload: {
      name: 'Updated interview rehearsal',
      dueAt: new Date(now.getTime() + 86_400_000).toISOString(),
      authoringTimezone: 'America/Sao_Paulo',
      conversationDurationSeconds: 1_200,
      stakeholder: {
        name: 'Bruno, clinic receptionist',
        description: 'Coordinates appointments and cancellations',
        systemPrompt:
          'Act as Bruno and reveal scheduling rules only when asked.',
        firstMessage: 'Hello, I need help improving our appointment process.',
        avatarAssetVersionId: 'stakeholder-02:v1',
        backgroundAssetVersionId: 'office-creative:v1',
        speechProfileId: 'male-en-us',
        automaticFeedbackVisible: false,
        promptAuthoringSpecification: {
          businessScenario: 'A clinic needs a scheduling application.',
          stakeholderRole: 'Clinic receptionist',
          interviewGoal: 'Discover the scheduling requirements.',
          discoverableInformation:
            'Cancellation rules and appointment priorities.',
          additionalBoundaries: 'Never discuss implementation details.',
          speechProfileId: 'male-en-us',
          conversationBehaviorPreset:
            STAKEHOLDER_CONVERSATION_BEHAVIOR_PRESET.NATURAL_NOVICE,
        },
      },
      activities: [
        {
          title: 'Requirements summary',
          type: ACTIVITY_TYPE.FREE_TEXT,
          configuration: {
            prompt: 'Summarize the requirements you discovered.',
          },
        },
      ],
    },
  })
  assert.equal(updated.statusCode, 200, updated.body)
  const updatedRoom = await app.db
    .select()
    .from(rooms)
    .where(eq(rooms.id, response.json().id))
    .get()
  const updatedConfiguration = await app.db
    .select()
    .from(roomExperienceConfigurations)
    .where(eq(roomExperienceConfigurations.roomId, response.json().id))
    .get()
  assert.equal(updatedRoom?.name, 'Updated interview rehearsal')
  assert.equal(updatedRoom?.conversationDurationSeconds, 1_200)
  assert.equal(
    (
      await app.db
        .select()
        .from(roomStakeholders)
        .where(eq(roomStakeholders.roomId, response.json().id))
        .get()
    )?.name,
    'Bruno, clinic receptionist',
  )
  assert.equal(updatedConfiguration?.avatarAssetVersionId, 'stakeholder-02:v1')
  assert.equal(
    (
      await app.db
        .select()
        .from(roomActivities)
        .where(eq(roomActivities.roomId, response.json().id))
    ).length,
    1,
  )

  const editableDraft = await app.inject({
    method: 'GET',
    url: `/api/instructor/scenarios/${response.json().id}`,
    headers: { cookie },
  })
  assert.equal(editableDraft.statusCode, 200, editableDraft.body)
  assert.equal(editableDraft.json().name, 'Updated interview rehearsal')
  assert.equal(
    editableDraft.json().stakeholder.name,
    'Bruno, clinic receptionist',
  )
  assert.equal(
    editableDraft.json().stakeholder.systemPrompt,
    'Act as Bruno and reveal scheduling rules only when asked.',
  )
  assert.equal(
    editableDraft.json().stakeholder.promptAuthoringSpecification
      .businessScenario,
    'A clinic needs a scheduling application.',
  )
  assert.equal(editableDraft.json().activities[0].title, 'Requirements summary')
})

test('only an instructor can provision a student', async () => {
  const server = await buildRehearsalTestServer()
  const { app } = server
  onTestFinished(() => server.closeRehearsalTestServer())

  const instructorId = randomUUID()
  const now = new Date()
  await seedAfterBootReconciliationCommit(async () => {
    await app.db.insert(user).values({
      id: instructorId,
      name: 'Instructor',
      email: 'owner@example.com',
      emailVerified: true,
      role: 'instructor',
      createdAt: now,
      updatedAt: now,
    })
    await app.db.insert(account).values({
      id: randomUUID(),
      accountId: instructorId,
      providerId: 'credential',
      userId: instructorId,
      password: await hashPassword('correct-horse'),
      createdAt: now,
      updatedAt: now,
    })
  })

  const signIn = await app.inject({
    method: 'POST',
    url: '/api/auth/sign-in/email',
    payload: { email: 'owner@example.com', password: 'correct-horse' },
  })
  const cookie = signIn.headers['set-cookie']
  assert.ok(cookie)

  const created = await app.inject({
    method: 'POST',
    url: '/api/instructor/students',
    headers: { cookie },
    payload: {
      name: 'Student',
      email: 'student@example.com',
      password: 'student-password',
    },
  })
  assert.equal(created.statusCode, 201)

  const studentSignIn = await app.inject({
    method: 'POST',
    url: '/api/auth/sign-in/email',
    payload: { email: 'student@example.com', password: 'student-password' },
  })
  const studentCookie = studentSignIn.headers['set-cookie']
  assert.ok(studentCookie)

  const denied = await app.inject({
    method: 'POST',
    url: '/api/instructor/students',
    headers: { cookie: studentCookie },
    payload: {
      name: 'Other',
      email: 'other@example.com',
      password: 'student-password',
    },
  })
  assert.equal(denied.statusCode, 403)

  const duplicate = await app.inject({
    method: 'POST',
    url: '/api/instructor/students',
    headers: { cookie },
    payload: {
      name: 'Hijacked',
      email: 'student@example.com',
      password: 'replaced-password',
    },
  })
  assert.equal(duplicate.statusCode, 409)

  const originalCredentialStillWorks = await app.inject({
    method: 'POST',
    url: '/api/auth/sign-in/email',
    payload: { email: 'student@example.com', password: 'student-password' },
  })
  assert.equal(originalCredentialStillWorks.statusCode, 200)
})

test('room lifecycle preserves existing evidence and enforces archival', async () => {
  const server = await buildRehearsalTestServer()
  const { app } = server
  onTestFinished(() => server.closeRehearsalTestServer())

  const now = new Date()
  const instructorId = randomUUID()
  const studentId = randomUUID()
  await seedAfterBootReconciliationCommit(async () => {
    for (const identity of [
      {
        id: instructorId,
        name: 'Instructor',
        email: 'lifecycle-owner@example.com',
        role: 'instructor' as const,
        password: 'correct-horse',
      },
      {
        id: studentId,
        name: 'Student',
        email: 'lifecycle-student@example.com',
        role: 'student' as const,
        password: 'student-password',
      },
    ]) {
      await app.db.insert(user).values({
        id: identity.id,
        name: identity.name,
        email: identity.email,
        role: identity.role,
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
      })
      await app.db.insert(account).values({
        id: randomUUID(),
        accountId: identity.id,
        providerId: 'credential',
        userId: identity.id,
        password: await hashPassword(identity.password),
        createdAt: now,
        updatedAt: now,
      })
    }
  })
  const instructorSignIn = await app.inject({
    method: 'POST',
    url: '/api/auth/sign-in/email',
    payload: {
      email: 'lifecycle-owner@example.com',
      password: 'correct-horse',
    },
  })
  const studentSignIn = await app.inject({
    method: 'POST',
    url: '/api/auth/sign-in/email',
    payload: {
      email: 'lifecycle-student@example.com',
      password: 'student-password',
    },
  })
  const cookie = instructorSignIn.headers['set-cookie']
  const studentCookie = studentSignIn.headers['set-cookie']
  assert.ok(cookie)
  assert.ok(studentCookie)

  const missingStream = await app.inject({
    method: 'GET',
    url: `/api/rehearsals/${randomUUID()}/events`,
    headers: { cookie: studentCookie },
  })
  assert.equal(missingStream.statusCode, 404)
  assert.equal(missingStream.json().code, 'REHEARSAL_LIVE_STREAM_NOT_FOUND')

  const roomId = randomUUID()
  await seedTestRoom(app.db, {
    id: roomId,
    instructorId,
    name: 'Published room',
    invitationCode: 'workflow-invite',
    lifecycleState: ROOM_LIFECYCLE_STATE.PUBLISHED,
    dueAt: new Date(now.getTime() + 86_400_000),
    authoringTimezone: 'America/Sao_Paulo',
    conversationDurationSeconds: 1_800,
    publishedAt: now,
    lifecycleVersion: 1,
    createdAt: now,
    updatedAt: now,
  })

  const instructorRooms = await app.inject({
    method: 'GET',
    url: '/api/rooms',
    headers: { cookie },
  })
  assert.equal(instructorRooms.statusCode, 200)
  assert.equal(
    instructorRooms.json()[0].lifecycleState,
    ROOM_LIFECYCLE_STATE.PUBLISHED,
  )
  const publishedStudentRooms = await app.inject({
    method: 'GET',
    url: '/api/rooms',
    headers: { cookie: studentCookie },
  })
  assert.equal(publishedStudentRooms.json().length, 0)

  const entered = await app.inject({
    method: 'POST',
    url: '/api/rehearsals/entry',
    headers: { cookie: studentCookie },
    payload: { key: 'workflow-invite' },
  })
  assert.equal(entered.statusCode, 200)
  const rehearsalId = entered.json().rehearsalId as string

  // Onboarding is Ready; only the explicit Start opens Stakeholder interaction.
  const beforeStart = await app.inject({
    method: 'POST',
    url: `/api/rehearsals/${rehearsalId}/messages`,
    headers: { cookie: studentCookie },
    payload: { message: 'too early', clientMessageId: randomUUID() },
  })
  assert.equal(beforeStart.statusCode, 409)
  assert.equal(
    beforeStart.json().code,
    'REHEARSAL_CAPABILITY_UNAVAILABLE_IN_CURRENT_STATE',
  )

  const started = await app.inject({
    method: 'POST',
    url: `/api/rehearsals/${rehearsalId}/start`,
    headers: { cookie: studentCookie },
    payload: { initialInteractionMode: 'text' },
  })
  assert.equal(started.statusCode, 201)
  assert.equal(started.json().state, REHEARSAL_LIFECYCLE_STATE.CONVERSING)
  const currentTabWorkspace = await app.inject({
    method: 'POST',
    url: '/api/rehearsals/entry',
    headers: { cookie: studentCookie },
    payload: { key: rehearsalId },
  })
  assert.equal(
    currentTabWorkspace.json().onboarding.interactionAccess
      .stakeholderConversationAllowed,
    true,
  )
  assert.equal(
    currentTabWorkspace.json().onboarding.interactionAccess
      .activityResponseEditingAllowed,
    true,
  )
  const competingTabWorkspace = await app.inject({
    method: 'POST',
    url: '/api/rehearsals/entry',
    headers: { cookie: studentCookie },
    payload: { key: rehearsalId },
  })
  assert.equal(
    competingTabWorkspace.json().onboarding.interactionAccess
      .stakeholderConversationAllowed,
    true,
  )
  const enrolledStudentRooms = await app.inject({
    method: 'GET',
    url: '/api/rooms',
    headers: { cookie: studentCookie },
  })
  assert.equal(enrolledStudentRooms.json()[0].invitationCode, null)
  const enrolledStudentRoom = await app.inject({
    method: 'GET',
    url: `/api/rooms/${roomId}`,
    headers: { cookie: studentCookie },
  })
  assert.equal(enrolledStudentRoom.json().invitationCode, null)

  // Both sides of a turn are written by the server now — the Speech Engine
  // socket for voice, this endpoint for typed input — so every stored message
  // is server-attested. There is no client-reported path left to trust.
  stubStakeholderReplies(app)
  const turn = await app.inject({
    method: 'POST',
    url: `/api/rehearsals/${rehearsalId}/messages`,
    headers: { cookie: studentCookie },
    payload: { message: 'student evidence', clientMessageId: randomUUID() },
  })
  assert.equal(turn.statusCode, 200)
  assert.deepEqual(
    (await app.db.select().from(messages).orderBy(messages.sequence)).map(
      (message) => [message.role, message.provenance],
    ),
    [
      ['stakeholder', 'server_attested'],
      ['student', 'server_attested'],
      ['stakeholder', 'server_attested'],
    ],
  )

  const instructorCannotParticipate = await app.inject({
    method: 'POST',
    url: `/api/rehearsals/${rehearsalId}/finalization`,
    headers: { cookie },
    payload: { confirmConversationEnd: true, answers: [] },
  })
  assert.equal(instructorCannotParticipate.statusCode, 403)
  assert.equal((await app.db.select().from(rehearsals)).length, 1)

  const studentRooms = await app.inject({
    method: 'GET',
    url: '/api/rooms',
    headers: { cookie: studentCookie },
  })
  assert.equal(studentRooms.json()[0].invitationCode, null)
  const resumedByInvitation = await app.inject({
    method: 'POST',
    url: '/api/rehearsals/entry',
    headers: { cookie: studentCookie },
    payload: { key: 'workflow-invite' },
  })
  assert.equal(resumedByInvitation.statusCode, 200)
  const continued = await app.inject({
    method: 'POST',
    url: `/api/rehearsals/${rehearsalId}/messages`,
    headers: { cookie: studentCookie },
    payload: { message: 'continues published', clientMessageId: randomUUID() },
  })
  assert.equal(continued.statusCode, 200)

  const archived = await app.inject({
    method: 'POST',
    url: `/api/rooms/${roomId}/archival`,
    headers: { cookie },
  })
  assert.equal(archived.statusCode, 201)
  assert.equal(archived.json().lifecycleState, ROOM_LIFECYCLE_STATE.ARCHIVED)
  assert.equal(archived.json().archivedRehearsalCount, 1)
  assert.equal(
    (
      await app.db
        .select()
        .from(rehearsals)
        .where(eq(rehearsals.roomId, roomId))
        .get()
    )?.lifecycleState,
    REHEARSAL_LIFECYCLE_STATE.ARCHIVED,
  )

  const readOnlyEntry = await app.inject({
    method: 'POST',
    url: '/api/rehearsals/entry',
    headers: { cookie: studentCookie },
    payload: { key: rehearsalId },
  })
  assert.equal(readOnlyEntry.statusCode, 200)
  assert.equal(readOnlyEntry.json().readOnlyReason, 'archived')
  assert.equal(readOnlyEntry.json().workspace.room.id, roomId)
  assert.equal(
    (
      await app.db
        .select()
        .from(rehearsals)
        .where(eq(rehearsals.roomId, roomId))
        .get()
    )?.completedAt,
    null,
  )
  const blocked = await app.inject({
    method: 'POST',
    url: `/api/rehearsals/${rehearsalId}/messages`,
    headers: { cookie: studentCookie },
    payload: { message: 'blocked', clientMessageId: randomUUID() },
  })
  assert.equal(blocked.statusCode, 403, blocked.body)

  const editBlocked = await app.inject({
    method: 'PATCH',
    url: `/api/rooms/${roomId}`,
    headers: { cookie },
    payload: { name: 'Rewritten history' },
  })
  assert.equal(editBlocked.statusCode, 409)

  // Archival is irreversible: a Room never returns to authoring or publication.
  const republished = await app.inject({
    method: 'POST',
    url: `/api/rooms/${roomId}/publication`,
    headers: { cookie },
    payload: {
      dueAt: new Date(now.getTime() + 172_800_000).toISOString(),
      authoringTimezone: 'America/Sao_Paulo',
      conversationDurationSeconds: 1_800,
    },
  })
  assert.equal(republished.statusCode, 409)
  assert.equal(
    republished.json().code,
    'REHEARSAL_ROOM_CANNOT_BE_PUBLISHED_FROM_CURRENT_STATE',
  )

  const extensionBlocked = await app.inject({
    method: 'POST',
    url: `/api/rooms/${roomId}/due-date-extensions`,
    headers: { cookie },
    payload: { dueAt: new Date(now.getTime() + 172_800_000).toISOString() },
  })
  assert.equal(extensionBlocked.statusCode, 409)

  // Deleting Evidence requires the owner's explicit data-loss confirmation.
  const unconfirmedDeletion = await app.inject({
    method: 'DELETE',
    url: `/api/rooms/${roomId}`,
    headers: { cookie },
    payload: {},
  })
  assert.equal(unconfirmedDeletion.statusCode, 422)
  assert.equal(
    unconfirmedDeletion.json().code,
    'REHEARSAL_ROOM_DELETION_CONFIRMATION_REQUIRED',
  )
  assert.equal(
    (await app.db.select().from(rooms).where(eq(rooms.id, roomId))).length,
    1,
  )
  const confirmedDeletion = await app.inject({
    method: 'DELETE',
    url: `/api/rooms/${roomId}`,
    headers: { cookie },
    payload: { confirmPermanentDataLoss: true },
  })
  assert.equal(confirmedDeletion.statusCode, 200)
  assert.equal(
    (
      await app.db
        .select()
        .from(rehearsals)
        .where(eq(rehearsals.roomId, roomId))
    ).length,
    0,
  )

  const emptyRoomId = randomUUID()
  await seedTestRoom(app.db, {
    id: emptyRoomId,
    instructorId,
    name: 'Disposable draft',
    lifecycleState: ROOM_LIFECYCLE_STATE.DRAFT,
    createdAt: now,
    updatedAt: now,
  })
  const deletedDraft = await app.inject({
    method: 'DELETE',
    url: `/api/rooms/${emptyRoomId}`,
    headers: { cookie },
    payload: { confirmPermanentDataLoss: true },
  })
  assert.equal(deletedDraft.statusCode, 200)

  for (const legacyUrl of [
    '/api/salas',
    '/api/participantes',
    `/api/rehearsals/${rehearsalId}/submissions`,
  ]) {
    assert.equal(
      (await app.inject({ method: 'GET', url: legacyUrl, headers: { cookie } }))
        .statusCode,
      404,
    )
  }
  assert.equal(
    (
      await app.inject({
        method: 'POST',
        url: `/api/rehearsals/${rehearsalId}/completion`,
        headers: { cookie: studentCookie },
      })
    ).statusCode,
    404,
  )
})
