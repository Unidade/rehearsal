import { stubStakeholderReplies } from '../helpers/deepseek'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { onTestFinished, test } from 'vitest'
import { hashPassword } from 'better-auth/crypto'
import { Result } from 'better-result'
import Fastify from 'fastify'
import {
  serializerCompiler,
  validatorCompiler,
  type FastifyPluginAsyncZod,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod'
import {
  ACTIVITY_TYPE,
  REHEARSAL_INITIAL_INTERACTION_MODE,
  REHEARSAL_LIFECYCLE_STATE,
  ROOM_COMMAND,
  USER_ROLE,
  type JsonObject,
  type UserRole,
} from '@rehearsal/shared'
import { HttpErrorMessageResponseSchema } from '@rehearsal/shared/contracts/http-error'
import {
  REHEARSAL_LIFECYCLE_HTTP_ERROR_CODE,
  RehearsalClockSchema,
  RehearsalEntrySchema,
  RehearsalLifecycleHttpErrorResponseSchema,
} from '@rehearsal/shared/contracts/rehearsal'
import { RoomEvidenceSchema } from '@rehearsal/shared/contracts/review'
import {
  ROOM_LIFECYCLE_HTTP_ERROR_CODE,
  RoomLifecycleHttpErrorResponseSchema,
  RoomListSchema,
  RoomSchema,
} from '@rehearsal/shared/contracts/room'
import { ScenarioResultSchema } from '@rehearsal/shared/contracts/scenario'
import { ProvisionedStudentSchema } from '@rehearsal/shared/contracts/student'
import { StatusCodes } from 'http-status-codes'
import { z } from 'zod'
import { account, user } from '../../src/db/auth.schema'
import errorHandlerPlugin from '../../src/plugins/app/zz-error-handler'
import { HttpError } from '../../src/shared/http/http-error'
import { RehearsalRoomDueDateHasElapsedError } from '../../src/modules/rooms/room-lifecycle'
import { replyWithDomainResult } from '../../src/transport/domain-error.http'
import { sendValidatedHttpErrorResponse } from '../../src/transport/http-error-reply'
import { describeHttpErrorResponses } from '../../src/transport/http-error-response.schemas'
import {
  buildRehearsalTestServer,
  seedAfterBootReconciliationCommit,
} from '../helpers/rehearsal-test-server'

type RehearsalTestApp = Awaited<
  ReturnType<typeof buildRehearsalTestServer>
>['app']

async function seedSignedInUser(app: RehearsalTestApp, role: UserRole) {
  const id = randomUUID()
  const email = `${role}-${id}@example.com`
  const password = `${role}-contract-password`
  const now = new Date()
  await seedAfterBootReconciliationCommit(async () => {
    await app.db
      .insert(user)
      .values({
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
    headers: { host: 'localhost:3001', origin: 'http://localhost:5173' },
    payload: { email, password },
  })
  assert.equal(signIn.statusCode, StatusCodes.OK)
  const cookie = signIn.headers['set-cookie']
  assert.ok(cookie)
  return { id, cookie }
}

function assertKeys(value: JsonObject, expectedKeys: string[]) {
  assert.deepEqual(Object.keys(value).sort(), [...expectedKeys].sort())
}

test('unknown command fields are rejected before any Room changes are persisted', async () => {
  const server = await buildRehearsalTestServer()
  const { app } = server
  onTestFinished(() => server.closeRehearsalTestServer())
  const instructor = await seedSignedInUser(app, USER_ROLE.INSTRUCTOR)
  const command = {
    name: 'Original Room',
    stakeholder: {
      name: 'Ana',
      systemPrompt: 'Answer as Ana.',
      firstMessage: 'Olá.',
      avatarAssetVersionId: 'stakeholder-01:v1',
      backgroundAssetVersionId: 'office-executive:v1',
      speechProfileId: 'male-pt-br',
    },
    activities: [
      {
        title: 'Summary',
        type: ACTIVITY_TYPE.FREE_TEXT,
        configuration: { prompt: 'Summarize.' },
      },
    ],
  }
  const created = await app.inject({
    method: 'POST',
    url: '/api/instructor/scenarios',
    headers: { cookie: instructor.cookie },
    payload: command,
  })
  assert.equal(created.statusCode, StatusCodes.CREATED)
  const { id: roomId } = ScenarioResultSchema.parse(created.json())
  const roomBefore = await app.inject({
    method: 'GET',
    url: `/api/rooms/${roomId}`,
    headers: { cookie: instructor.cookie },
  })
  assert.equal(roomBefore.statusCode, StatusCodes.OK)

  const patch = await app.inject({
    method: 'PATCH',
    url: `/api/rooms/${roomId}`,
    headers: { cookie: instructor.cookie },
    payload: { name: 'Must not be saved', dueDate: '2026-12-01T12:00:00.000Z' },
  })
  assert.equal(patch.statusCode, StatusCodes.BAD_REQUEST)
  HttpErrorMessageResponseSchema.parse(patch.json())

  const invalidScenarioCommands = [
    {
      ...command,
      name: 'Must not be saved',
      dueDate: '2026-12-01T12:00:00.000Z',
    },
    { ...command, stakeholder: { ...command.stakeholder, voiceEnable: false } },
    {
      ...command,
      activities: [
        {
          ...command.activities[0],
          configuration: { prompt: 'Changed', promt: 'Typo' },
        },
      ],
    },
  ]
  for (const payload of invalidScenarioCommands) {
    const rejected = await app.inject({
      method: 'PUT',
      url: `/api/instructor/scenarios/${roomId}`,
      headers: { cookie: instructor.cookie },
      payload,
    })
    assert.equal(rejected.statusCode, StatusCodes.BAD_REQUEST)
    HttpErrorMessageResponseSchema.parse(rejected.json())
  }
  const roomAfter = await app.inject({
    method: 'GET',
    url: `/api/rooms/${roomId}`,
    headers: { cookie: instructor.cookie },
  })
  assert.equal(roomAfter.statusCode, StatusCodes.OK)
  assert.deepEqual(roomAfter.json(), roomBefore.json())
  const scenarioAfter = await app.inject({
    method: 'GET',
    url: `/api/instructor/scenarios/${roomId}`,
    headers: { cookie: instructor.cookie },
  })
  assert.equal(scenarioAfter.statusCode, StatusCodes.OK)
  assert.equal(scenarioAfter.json().stakeholder.voiceEnabled, true)
  assert.equal(
    scenarioAfter.json().activities[0].configuration.prompt,
    'Summarize.',
  )
})

test('speech profile previews are instructor-only and refuse without a configured voice provider', async () => {
  const server = await buildRehearsalTestServer()
  const { app } = server
  onTestFinished(() => server.closeRehearsalTestServer())
  const instructor = await seedSignedInUser(app, USER_ROLE.INSTRUCTOR)
  const student = await seedSignedInUser(app, USER_ROLE.STUDENT)
  const previewUrl = (speechProfileId: string) =>
    `/api/instructor/speech-profiles/${speechProfileId}/preview`

  const cases = [
    {
      cookie: student.cookie,
      url: previewUrl('male-pt-br'),
      payload: {},
      statusCode: StatusCodes.FORBIDDEN,
    },
    {
      cookie: instructor.cookie,
      url: previewUrl('unknown-voice'),
      payload: {},
      statusCode: StatusCodes.BAD_REQUEST,
    },
    {
      cookie: instructor.cookie,
      url: previewUrl('male-pt-br'),
      payload: { text: 'x'.repeat(401) },
      statusCode: StatusCodes.BAD_REQUEST,
    },
    {
      cookie: instructor.cookie,
      url: previewUrl('male-pt-br'),
      payload: { txt: 'Olá' },
      statusCode: StatusCodes.BAD_REQUEST,
    },
    // The test server strips FISH_API_KEY, so a valid request reaches the
    // gateway and is refused there rather than calling Fish.
    {
      cookie: instructor.cookie,
      url: previewUrl('male-pt-br'),
      payload: { text: 'Olá.' },
      statusCode: StatusCodes.SERVICE_UNAVAILABLE,
    },
  ]
  for (const { cookie, url, payload, statusCode } of cases) {
    const response = await app.inject({
      method: 'POST',
      url,
      headers: { cookie },
      payload,
    })
    assert.equal(
      response.statusCode,
      statusCode,
      `${url} ${JSON.stringify(payload)}`,
    )
    HttpErrorMessageResponseSchema.parse(response.json())
  }
})

test('serialized success and coded error bodies match the shared contracts', async () => {
  const server = await buildRehearsalTestServer()
  const { app } = server
  onTestFinished(() => server.closeRehearsalTestServer())
  const instructor = await seedSignedInUser(app, USER_ROLE.INSTRUCTOR)
  const student = await seedSignedInUser(app, USER_ROLE.STUDENT)

  const created = await app.inject({
    method: 'POST',
    url: '/api/instructor/scenarios',
    headers: { cookie: instructor.cookie },
    payload: {
      name: 'Contract rehearsal',
      stakeholder: {
        name: 'Ana',
        description: null,
        systemPrompt: 'Answer as Ana.',
        firstMessage: 'Olá.',
        avatarAssetVersionId: 'stakeholder-01:v1',
        backgroundAssetVersionId: 'office-executive:v1',
        speechProfileId: 'male-pt-br',
      },
      activities: [
        {
          title: 'Summary',
          type: ACTIVITY_TYPE.FREE_TEXT,
          configuration: { prompt: 'Summarize.' },
        },
      ],
    },
  })
  assert.equal(created.statusCode, StatusCodes.CREATED)
  const scenario = ScenarioResultSchema.parse(created.json())
  assert.ok(scenario.invitationCode)

  // Persisted instants have second precision.
  const dueAt = new Date(Math.floor(Date.now() / 1_000) * 1_000 + 86_400_000)
  const published = await app.inject({
    method: 'POST',
    url: `/api/rooms/${scenario.id}/publication`,
    headers: { cookie: instructor.cookie },
    payload: {
      dueAt: dueAt.toISOString(),
      authoringTimezone: 'America/Sao_Paulo',
      conversationDurationSeconds: 600,
    },
  })
  assert.equal(published.statusCode, StatusCodes.CREATED)
  const room = RoomSchema.parse(published.json())
  assert.equal(room.dueAt, dueAt.toISOString())
  // The owner's projection lists what the Published Room now accepts.
  assert.deepEqual(room.allowedCommands, [
    ROOM_COMMAND.EXTEND_DUE_DATE,
    ROOM_COMMAND.ARCHIVE,
    ROOM_COMMAND.DUPLICATE,
  ])

  // A coded failure carries exactly its declared details, timestamps as ISO strings.
  const earlierDueAt = new Date(dueAt.getTime() - 3_600_000)
  const shortened = await app.inject({
    method: 'POST',
    url: `/api/rooms/${scenario.id}/due-date-extensions`,
    headers: { cookie: instructor.cookie },
    payload: { dueAt: earlierDueAt.toISOString() },
  })
  assert.equal(shortened.statusCode, StatusCodes.UNPROCESSABLE_ENTITY)
  assert.deepEqual(
    RoomLifecycleHttpErrorResponseSchema.parse(shortened.json()),
    {
      code: ROOM_LIFECYCLE_HTTP_ERROR_CODE.ROOM_DUE_DATE_MUST_BE_EXTENDED,
      message: shortened.json().message,
      details: {
        currentDueAt: dueAt.toISOString(),
        requestedDueAt: earlierDueAt.toISOString(),
      },
    },
  )

  const entered = await app.inject({
    method: 'POST',
    url: '/api/rehearsals/entry',
    headers: { cookie: student.cookie },
    payload: { key: scenario.invitationCode },
  })
  assert.equal(entered.statusCode, StatusCodes.OK, entered.body)
  const entry = RehearsalEntrySchema.parse(entered.json())
  assertKeys(entered.json(), RehearsalEntrySchema.keyof().options)
  assert.equal(
    entry.workspace.rehearsal.lifecycleState,
    REHEARSAL_LIFECYCLE_STATE.READY,
  )

  const prematureFinalization = await app.inject({
    method: 'POST',
    url: `/api/rehearsals/${entry.rehearsalId}/finalization`,
    headers: { cookie: student.cookie },
    payload: { confirmConversationEnd: true, answers: [] },
  })
  assert.equal(prematureFinalization.statusCode, StatusCodes.CONFLICT)
  assert.deepEqual(
    RehearsalLifecycleHttpErrorResponseSchema.parse(
      prematureFinalization.json(),
    ),
    {
      code: REHEARSAL_LIFECYCLE_HTTP_ERROR_CODE.CANNOT_BE_FINALIZED_FROM_CURRENT_STATE,
      message: prematureFinalization.json().message,
      details: { currentState: REHEARSAL_LIFECYCLE_STATE.READY },
    },
  )

  const started = await app.inject({
    method: 'POST',
    url: `/api/rehearsals/${entry.rehearsalId}/start`,
    headers: { cookie: student.cookie },
    payload: {
      initialInteractionMode: REHEARSAL_INITIAL_INTERACTION_MODE.TEXT,
    },
  })
  assert.equal(started.statusCode, StatusCodes.CREATED)
  assert.equal(
    RehearsalClockSchema.parse(started.json()).state,
    REHEARSAL_LIFECYCLE_STATE.CONVERSING,
  )

  stubStakeholderReplies(app)
  const typedTurn = await app.inject({
    method: 'POST',
    url: `/api/rehearsals/${entry.rehearsalId}/messages`,
    headers: { cookie: student.cookie },
    payload: {
      message: 'What does the clinic need?',
      clientMessageId: randomUUID(),
    },
  })
  assert.equal(typedTurn.statusCode, StatusCodes.OK)

  // A Student sees the Room without its Invitation code.
  const studentRooms = await app.inject({
    method: 'GET',
    url: '/api/rooms',
    headers: { cookie: student.cookie },
  })
  assert.equal(studentRooms.statusCode, StatusCodes.OK)
  assert.deepEqual(
    RoomListSchema.parse(studentRooms.json()).map(
      ({ invitationCode, allowedCommands }) => ({
        invitationCode,
        allowedCommands,
      }),
    ),
    [{ invitationCode: null, allowedCommands: [] }],
  )

  // Evidence messages are presented, never serialized database rows.
  const evidence = await app.inject({
    method: 'GET',
    url: `/api/instructor/rooms/${scenario.id}/evidence`,
    headers: { cookie: instructor.cookie },
  })
  assert.equal(evidence.statusCode, StatusCodes.OK)
  const roomEvidence = RoomEvidenceSchema.parse(evidence.json())
  const [rehearsalEvidence] = roomEvidence.rehearsals
  assert.ok(rehearsalEvidence)
  assert.ok(rehearsalEvidence.messages.length >= 2)
  // Reviewers see each Activity's options, never its grading rule.
  for (const activity of evidence.json().activities) {
    assert.equal('correctOptionId' in activity.configuration, false)
  }
  for (const message of evidence.json().rehearsals[0].messages) {
    assertKeys(message, [
      'id',
      'role',
      'provenance',
      'content',
      'createdAt',
      'modality',
      'recordingSource',
      'liveSessionId',
    ])
  }

  const provisioned = await app.inject({
    method: 'POST',
    url: '/api/instructor/students',
    headers: { cookie: instructor.cookie },
    payload: {
      name: 'New student',
      email: `provisioned-${randomUUID()}@example.com`,
      password: 'new-student-password',
    },
  })
  assert.equal(provisioned.statusCode, StatusCodes.CREATED)
  ProvisionedStudentSchema.parse(provisioned.json())
  assertKeys(provisioned.json(), ['id', 'name', 'email'])

  // The OpenAPI document is generated from the same response schemas.
  const documentation = await app.inject({
    method: 'GET',
    url: '/documentation/json',
    headers: { cookie: instructor.cookie },
  })
  assert.equal(documentation.statusCode, StatusCodes.OK)
  assert.ok(
    documentation.json().paths['/api/rooms/{id}/publication'].post.responses[
      '4XX'
    ],
  )

  // Uncoded failures carry only a message.
  const invalidCommand = await app.inject({
    method: 'POST',
    url: `/api/rooms/${scenario.id}/due-date-extensions`,
    headers: { cookie: instructor.cookie },
    payload: { dueAt: 'next week' },
  })
  assert.equal(invalidCommand.statusCode, StatusCodes.BAD_REQUEST)
  HttpErrorMessageResponseSchema.parse(invalidCommand.json())
})

/** A coded failure only the fixture route below declares. */
const DECLARED_TEST_FAILURE_CODE = 'HTTP_CONTRACT_TEST_DECLARED_FAILURE'

test('domain failures and faults reach the wire only through their declared error schemas', async () => {
  const app = Fastify({ logger: false }).withTypeProvider<ZodTypeProvider>()
  app.setValidatorCompiler(validatorCompiler)
  app.setSerializerCompiler(serializerCompiler)
  onTestFinished(() => app.close())
  await app.register(errorHandlerPlugin)

  const declaredHttpErrorResponseSchema = z
    .object({
      code: z.literal(DECLARED_TEST_FAILURE_CODE),
      message: z.string(),
      details: z.object({ roomId: z.string() }).strict(),
    })
    .strict()
  const roomDueDateHasElapsed = () =>
    Result.err(
      new RehearsalRoomDueDateHasElapsedError({
        dueAt: new Date('2026-08-15T12:00:00.000Z'),
      }),
    )
  const leakingRoutes: FastifyPluginAsyncZod = async (fastify) => {
    const ok = z.object({ ok: z.boolean() })
    const roomSchema = {
      response: {
        [StatusCodes.CREATED]: ok,
        ...describeHttpErrorResponses(RoomLifecycleHttpErrorResponseSchema),
      },
    }
    const fixtureSchema = {
      response: {
        [StatusCodes.OK]: ok,
        ...describeHttpErrorResponses(declaredHttpErrorResponseSchema),
      },
    }
    fastify.get(
      '/declared-result',
      { schema: roomSchema },
      async (_request, reply) =>
        replyWithDomainResult(
          reply.code(StatusCodes.CREATED),
          roomDueDateHasElapsed(),
        ),
    )
    fastify.get(
      '/undeclared-result-code',
      { schema: fixtureSchema },
      async (_request, reply) =>
        replyWithDomainResult(reply, roomDueDateHasElapsed()),
    )
    fastify.get(
      '/declared-detail',
      { schema: fixtureSchema },
      async (_request, reply) =>
        sendValidatedHttpErrorResponse(reply, StatusCodes.CONFLICT, {
          code: DECLARED_TEST_FAILURE_CODE,
          message: 'declared failure',
          details: { roomId: 'room-1' },
        }),
    )
    fastify.get(
      '/undeclared-detail',
      { schema: fixtureSchema },
      async (_request, reply) =>
        sendValidatedHttpErrorResponse(reply, StatusCodes.CONFLICT, {
          code: DECLARED_TEST_FAILURE_CODE,
          message: 'declared failure',
          details: { roomId: 'room-1', providerSecret: 'sk-live' },
        }),
    )
    fastify.get(
      '/undeclared-code',
      { schema: fixtureSchema },
      async (_request, reply) =>
        sendValidatedHttpErrorResponse(reply, StatusCodes.CONFLICT, {
          code: 'HTTP_CONTRACT_TEST_UNKNOWN_FAILURE',
          message: 'undeclared failure',
          details: { providerSecret: 'sk-live' },
        }),
    )
    fastify.get('/invalid-success', { schema: fixtureSchema }, async () => ({
      ok: 'sk-live',
    }))
    fastify.get(
      '/invalid-server-error',
      { schema: fixtureSchema },
      async (_request, reply) =>
        sendValidatedHttpErrorResponse(reply, StatusCodes.SERVICE_UNAVAILABLE, {
          code: DECLARED_TEST_FAILURE_CODE,
          message: 'declared failure',
          details: { providerSecret: 'sk-live' },
        }),
    )
    fastify.get('/unexpected-fault', { schema: fixtureSchema }, async () => {
      throw new Error('provider rejected sk-live')
    })
    fastify.get('/without-response-schema', async () => {
      throw new HttpError(StatusCodes.FORBIDDEN, 'student role required')
    })
  }
  await app.register(leakingRoutes)

  // An expected failure overrides the success status the route prepared.
  const declaredResult = await app.inject({
    method: 'GET',
    url: '/declared-result',
  })
  assert.equal(declaredResult.statusCode, StatusCodes.CONFLICT)
  assert.deepEqual(declaredResult.json(), {
    code: ROOM_LIFECYCLE_HTTP_ERROR_CODE.ROOM_DUE_DATE_HAS_ELAPSED,
    message: 'the Room due date has already elapsed',
    details: { dueAt: '2026-08-15T12:00:00.000Z' },
  })

  const declaredDetail = await app.inject({
    method: 'GET',
    url: '/declared-detail',
  })
  assert.equal(declaredDetail.statusCode, StatusCodes.CONFLICT)
  assert.deepEqual(declaredDetail.json(), {
    code: DECLARED_TEST_FAILURE_CODE,
    message: 'declared failure',
    details: { roomId: 'room-1' },
  })

  for (const url of [
    '/undeclared-result-code',
    '/undeclared-detail',
    '/undeclared-code',
    '/invalid-success',
    '/invalid-server-error',
    '/unexpected-fault',
  ]) {
    const undeclared = await app.inject({ method: 'GET', url })
    assert.equal(undeclared.statusCode, StatusCodes.INTERNAL_SERVER_ERROR, url)
    assert.match(undeclared.headers['content-type'] ?? '', /^application\/json/)
    assert.deepEqual(
      undeclared.json(),
      { message: 'Internal server error' },
      url,
    )
    assert.doesNotMatch(
      undeclared.body,
      /sk-live|providerSecret|HTTP_CONTRACT_TEST_UNKNOWN_FAILURE|DUE_DATE_HAS_ELAPSED/,
      url,
    )
  }
  const unvalidatedRoute = await app.inject({
    method: 'GET',
    url: '/without-response-schema',
  })
  assert.equal(unvalidatedRoute.statusCode, StatusCodes.FORBIDDEN)
  assert.deepEqual(unvalidatedRoute.json(), {
    message: 'student role required',
  })
})
