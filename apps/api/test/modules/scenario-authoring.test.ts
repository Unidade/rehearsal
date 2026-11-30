import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { onTestFinished, test } from 'vitest'
import { ACTIVITY_TYPE, ROOM_LIFECYCLE_STATE } from '@rehearsal/shared'
import type { ScenarioDraftInput } from '@rehearsal/shared/contracts/scenario'
import { asc, count, eq } from 'drizzle-orm'
import { user } from '../../src/db/auth.schema'
import {
  roomStakeholders,
  avatarAssetVersions,
  roomActivities,
  roomExperienceConfigurations,
  rooms,
} from '../../src/db/domain.schema'
import { VOICE_PROFILE } from '../../src/modules/live-agent/voice-profiles'
import { createScenario } from '../../src/modules/scenarios/scenario.service'
import { expectDomainResultValue } from '../helpers/domain-result'
import {
  buildRehearsalTestServer,
  seedAfterBootReconciliationCommit,
} from '../helpers/rehearsal-test-server'

test('scenario authoring saves the complete aggregate and rolls back failures', async () => {
  const server = await buildRehearsalTestServer()
  const { app } = server
  onTestFinished(() => server.closeRehearsalTestServer())

  const now = new Date()
  const instructorId = randomUUID()
  await seedAfterBootReconciliationCommit(() =>
    app.db.insert(user).values({
      id: instructorId,
      name: 'Instructor',
      email: 'owner@example.com',
      emailVerified: true,
      role: 'instructor',
      createdAt: now,
      updatedAt: now,
    }),
  )
  const input = {
    name: 'Requirements interview',
    dueAt: null,
    authoringTimezone: 'America/Sao_Paulo',
    conversationDurationSeconds: 1_800,
    stakeholder: {
      name: 'Library manager',
      description: 'Manages a university library',
      systemPrompt: 'Act as the library manager.',
      firstMessage: 'Welcome to the requirements interview.',
      avatarAssetVersionId: 'stakeholder-01:v1',
      backgroundAssetVersionId: 'office-executive:v1',
      speechProfileId: VOICE_PROFILE.ENGLISH_MALE,
      automaticFeedbackVisible: true,
    },
    activities: [
      {
        title: 'Summary',
        type: ACTIVITY_TYPE.FREE_TEXT,
        configuration: { prompt: 'Summarize the requirements.' },
      },
      {
        title: 'Priority',
        type: ACTIVITY_TYPE.SINGLE_CHOICE,
        configuration: {
          prompt: 'Choose the highest priority.',
          options: [
            { id: 'catalog', label: 'Catalog' },
            { id: 'loan', label: 'Loan' },
          ],
          correctOptionId: 'loan',
        },
      },
    ],
  } satisfies ScenarioDraftInput

  const created = expectDomainResultValue(
    await createScenario(app, instructorId, input),
  )
  assert.match(created.invitationCode, /^[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/)
  assert.equal(created.lifecycleState, ROOM_LIFECYCLE_STATE.DRAFT)
  const initialRoom = await app.db
    .select()
    .from(rooms)
    .where(eq(rooms.id, created.id))
    .get()
  assert.equal(initialRoom?.lifecycleState, ROOM_LIFECYCLE_STATE.DRAFT)
  assert.equal(initialRoom?.conversationDurationSeconds, 1_800)
  const savedAvatar = await app.db
    .select()
    .from(avatarAssetVersions)
    .where(eq(avatarAssetVersions.id, 'stakeholder-01:v1'))
    .get()
  const savedConfiguration = await app.db
    .select()
    .from(roomExperienceConfigurations)
    .where(eq(roomExperienceConfigurations.roomId, created.id))
    .get()
  assert.equal(savedAvatar?.version, 1)
  assert.equal(
    (
      await app.db
        .select()
        .from(roomStakeholders)
        .where(eq(roomStakeholders.roomId, created.id))
        .get()
    )?.description,
    'Manages a university library',
  )
  assert.equal(
    savedConfiguration?.backgroundAssetVersionId,
    'office-executive:v1',
  )
  assert.equal(
    (
      await app.db
        .select({ value: count() })
        .from(roomExperienceConfigurations)
        .where(eq(roomExperienceConfigurations.roomId, created.id))
        .get()
    )?.value,
    1,
  )
  assert.equal(
    (
      await app.db
        .select({ value: count() })
        .from(roomActivities)
        .where(eq(roomActivities.roomId, created.id))
        .get()
    )?.value,
    2,
  )
  const orderedActivities = await app.db
    .select({ title: roomActivities.title, position: roomActivities.position })
    .from(roomActivities)
    .where(eq(roomActivities.roomId, created.id))
    .orderBy(asc(roomActivities.position))
  assert.deepEqual(orderedActivities, [
    { title: 'Summary', position: 0 },
    { title: 'Priority', position: 1 },
  ])

  // Fail after the Room and its configuration have been written. An invalid
  // answer is rejected by the input schema before any transaction starts.
  await app.databaseClient.execute(`
    CREATE TRIGGER reject_scenario_activity_for_rollback_test
    BEFORE INSERT ON atividades_sala
    WHEN NEW.titulo = 'Fail after Room persistence'
    BEGIN
      SELECT RAISE(ABORT, 'scenario rollback test');
    END
  `)
  try {
    await assert.rejects(
      () =>
        createScenario(app, instructorId, {
          ...input,
          name: 'Conflicting scenario',
          stakeholder: { ...input.stakeholder, name: 'Must roll back' },
          activities: [
            {
              title: 'Fail after Room persistence',
              type: ACTIVITY_TYPE.FREE_TEXT,
              configuration: { prompt: 'Summarize the requirements.' },
            },
          ],
        }),
      (error) => {
        assert.ok(error instanceof Error)
        assert.ok(error.cause instanceof Error)
        assert.match(error.cause.message, /scenario rollback test/)
        return true
      },
    )
  } finally {
    await app.databaseClient.execute(
      'DROP TRIGGER reject_scenario_activity_for_rollback_test',
    )
  }
  assert.equal(
    (await app.db.select({ value: count() }).from(rooms).get())?.value,
    1,
  )
  assert.equal(
    (
      await app.db
        .select({ value: count() })
        .from(roomExperienceConfigurations)
        .get()
    )?.value,
    1,
  )
  assert.equal(
    (await app.db.select({ value: count() }).from(roomActivities).get())?.value,
    2,
  )
})
