import {
  seedTestRoom,
  seedTestRehearsal,
} from '../helpers/rehearsal-domain-fixtures'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { describe, expect, onTestFinished, test, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import {
  LIVE_AGENT_FAILURE_CODE,
  LIVE_AGENT_FAILURE_STAGE,
  REHEARSAL_INITIAL_INTERACTION_MODE,
  REHEARSAL_LIFECYCLE_STATE,
  ROOM_LIFECYCLE_STATE,
} from '@rehearsal/shared'
import { user } from '../../src/db/auth.schema'
import {
  liveAgentSessions,
  liveAgentSessionFailures,
  speechProfileVersions,
  rehearsals,
} from '../../src/db/domain.schema'
import { LiveAgentSessionRepository } from '../../src/modules/live-agent/live-agent-session.repository'
import {
  acquireRehearsalLiveAttachment,
  endAbandonedRehearsalLiveSessions,
  endRehearsalLiveSession,
  endUnavailableRehearsalLiveSessions,
  readLiveAgentSessionContext,
  recordLiveAgentFailure,
  recordLiveAgentRuntime,
} from '../../src/modules/live-agent/live-agent-session.service'
import {
  LIVE_AGENT_SESSION_STATUS,
  type LiveAgentSessionGrant,
} from '../../src/modules/live-agent/live-agent-session'
import { LiveAgentSessionUnavailableError } from '../../src/modules/live-agent/live-agent-error'
import type { LiveAgentRoomGateway } from '../../src/modules/live-agent/livekit.gateway'
import { RehearsalNotEnteredError } from '../../src/modules/rehearsals/rehearsal-error'
import { RehearsalInteractionUnavailableError } from '../../src/modules/rehearsals/rehearsal-lifecycle'
import { finalizeRehearsal } from '../../src/modules/rehearsals/rehearsal.service'
import { archiveRoom } from '../../src/modules/rooms/room.service'
import { VOICE_PROFILE } from '../../src/modules/live-agent/voice-profiles'
import {
  expectDomainResultError,
  expectDomainResultValue,
} from '../helpers/domain-result'
import {
  buildRehearsalTestServer,
  seedAfterBootReconciliationCommit,
} from '../helpers/rehearsal-test-server'

async function createLiveAgentSessionCapabilityFixture() {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-08-22T12:00:00.000Z'))
  onTestFinished(() => {
    vi.useRealTimers()
  })
  const server = await buildRehearsalTestServer()
  const { app } = server
  onTestFinished(() => server.closeRehearsalTestServer())
  const now = new Date('2026-08-22T12:00:00.000Z')
  const instructorId = randomUUID()
  const studentId = randomUUID()
  const roomId = randomUUID()
  const rehearsalId = randomUUID()
  await seedAfterBootReconciliationCommit(async () => {
    await app.db
      .insert(user)
      .values([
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
          email: `${studentId}@example.com`,
          emailVerified: true,
          role: 'student',
          createdAt: now,
          updatedAt: now,
        },
      ])
      .run()
    await seedTestRoom(app.db, {
      id: roomId,
      instructorId,
      name: 'Capability room',
      invitationCode: `capability-${randomUUID()}`,
      lifecycleState: ROOM_LIFECYCLE_STATE.PUBLISHED,
      dueAt: new Date(now.getTime() + 3_600_000),
      authoringTimezone: 'America/Santarem',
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
      readyAt: now,
      startedAt: now,
      lifecycleState: REHEARSAL_LIFECYCLE_STATE.CONVERSING,
      initialInteractionMode: REHEARSAL_INITIAL_INTERACTION_MODE.VOICE,
      createdAt: now,
      updatedAt: now,
    })
  })
  const grant: LiveAgentSessionGrant = {
    liveSessionId: 'fixture-live-session',
    rehearsalId,
    roomId,
    studentId,
    liveKitRoomName: `rehearsal-${rehearsalId}`,
  }
  return {
    app,
    db: app.db,
    grant,
  }
}

async function claimLiveAgentSessionProvisioning(
  repository: LiveAgentSessionRepository,
  grant: Omit<LiveAgentSessionGrant, 'liveSessionId'>,
) {
  const claim = await repository.claimProvisioning(grant)
  if (!claim.claimed)
    assert.fail('expected the provisioning claim to be granted')
  return claim
}

type LiveAgentSessionCapabilityFixture = Awaited<
  ReturnType<typeof createLiveAgentSessionCapabilityFixture>
>

/** Puts the fixture Rehearsal in Conversing with a voice-ready Room configuration. */
/**
 * A room provider whose provisioning can be held open, so a test can act while
 * one request owns the claim and its remote calls are still in flight.
 */
function installRecordingLiveAgentRoomGateway(
  fixture: LiveAgentSessionCapabilityFixture,
  options: { holdProvisioning?: boolean; failProvisioning?: boolean } = {},
) {
  const provisionedRoomNames: string[] = []
  const closedRoomNames: string[] = []
  const tokenIdentities: string[] = []
  let releaseProvisioning: () => void = () => undefined
  const provisioningReleased = new Promise<void>((resolve) => {
    releaseProvisioning = resolve
  })
  let signalProvisioningStarted: () => void = () => undefined
  const provisioningStarted = new Promise<void>((resolve) => {
    signalProvisioningStarted = resolve
  })
  const liveRoomNames = new Set<string>()
  const agentLeftRoomNames = new Set<string>()
  const gateway: LiveAgentRoomGateway = {
    getPublicUrl: () => 'ws://livekit.test',
    inspectRoom: async (liveKitRoomName) => ({
      roomExists: liveRoomNames.has(liveKitRoomName),
      agentPresent:
        liveRoomNames.has(liveKitRoomName) &&
        !agentLeftRoomNames.has(liveKitRoomName),
    }),
    ensureRoomAndAgent: async ({ liveKitRoomName }) => {
      provisionedRoomNames.push(liveKitRoomName)
      signalProvisioningStarted()
      if (options.holdProvisioning) await provisioningReleased
      if (options.failProvisioning) throw new Error('dispatch refused')
      liveRoomNames.add(liveKitRoomName)
      return `dispatch-${provisionedRoomNames.length}`
    },
    mintStudentToken: async ({ liveKitRoomName, participantIdentity }) => {
      tokenIdentities.push(participantIdentity)
      return `token-for-${liveKitRoomName}`
    },
    closeRoom: async (liveKitRoomName) => {
      closedRoomNames.push(liveKitRoomName)
      liveRoomNames.delete(liveKitRoomName)
    },
  }
  fixture.app.liveAgentRoomGateway = gateway
  return {
    provisionedRoomNames,
    closedRoomNames,
    tokenIdentities,
    provisioningStarted,
    releaseProvisioning,
    /** The Agent's worker died: the room stays, the Agent does not come back. */
    loseAgent: (liveKitRoomName: string) =>
      agentLeftRoomNames.add(liveKitRoomName),
  }
}

async function insertLiveAgentFixtureStudent(
  fixture: LiveAgentSessionCapabilityFixture,
) {
  const now = new Date()
  const studentId = randomUUID()
  await fixture.db
    .insert(user)
    .values({
      id: studentId,
      name: 'Other Student',
      email: `${studentId}@example.com`,
      emailVerified: true,
      role: 'student',
      createdAt: now,
      updatedAt: now,
    })
    .run()
  return studentId
}

describe('Live Agent Session Capability Repository interface', () => {
  test('reuses one room and one Agent dispatch across browser attachments', async () => {
    const fixture = await createLiveAgentSessionCapabilityFixture()
    let provisionCount = 0
    fixture.app.liveAgentRoomGateway = {
      getPublicUrl: () => 'ws://livekit.test',
      inspectRoom: async () => ({ roomExists: true, agentPresent: true }),
      ensureRoomAndAgent: async () => {
        provisionCount += 1
        return 'dispatch-1'
      },
      mintStudentToken: async ({ liveKitRoomName }) =>
        `token-for-${liveKitRoomName}`,
      closeRoom: async () => undefined,
    }

    const first = expectDomainResultValue(
      await acquireRehearsalLiveAttachment(
        fixture.app,
        fixture.grant.rehearsalId,
        fixture.grant.studentId,
      ),
    )
    const second = expectDomainResultValue(
      await acquireRehearsalLiveAttachment(
        fixture.app,
        fixture.grant.rehearsalId,
        fixture.grant.studentId,
      ),
    )

    expect(second.liveSessionId).toBe(first.liveSessionId)
    expect(second.roomName).toBe(first.roomName)
    expect(second.participantIdentity).toBe(first.participantIdentity)
    expect(provisionCount).toBe(1)
  })
  test('survives repository reconstruction against the same SQLite database', async () => {
    const fixture = await createLiveAgentSessionCapabilityFixture()
    const firstRepository = new LiveAgentSessionRepository(
      fixture.db,
      () => new Date('2026-08-22T12:00:00.000Z'),
      () => 'durable-token',
      () => 'durable-session',
    )
    const { liveSessionId: _liveSessionId, ...grant } = fixture.grant
    const created = await claimLiveAgentSessionProvisioning(
      firstRepository,
      grant,
    )
    await firstRepository.markActive(created.record.id, 'dispatch-1')
    const reconstructedRepository = new LiveAgentSessionRepository(
      fixture.db,
      () => new Date('2026-08-22T12:01:00.000Z'),
    )

    expect(
      await reconstructedRepository.resolve(created.liveAgentSessionToken),
    ).toEqual({
      ...fixture.grant,
      liveSessionId: 'durable-session',
    })
  })

  test('ends one generation before creating its successor', async () => {
    const fixture = await createLiveAgentSessionCapabilityFixture()
    const generatedTokens = ['first-token', 'replacement-token']
    const repository = new LiveAgentSessionRepository(
      fixture.db,
      () => new Date('2026-08-22T12:00:00.000Z'),
      () => generatedTokens.shift() ?? 'unexpected',
    )
    const { liveSessionId: _liveSessionId, ...grant } = fixture.grant
    const first = await claimLiveAgentSessionProvisioning(repository, grant)
    await repository.markActive(first.record.id, 'dispatch-1')
    const ending = await repository.beginEndingCurrent(
      fixture.grant.rehearsalId,
    )
    await repository.finishEnding(ending!.id)
    const replacement = await claimLiveAgentSessionProvisioning(repository, {
      ...grant,
      liveKitRoomName: `${grant.liveKitRoomName}-generation-2`,
    })
    await repository.markActive(replacement.record.id, 'dispatch-2')

    expect(await repository.resolve(first.liveAgentSessionToken)).toBeNull()
    expect(
      (await repository.resolve(replacement.liveAgentSessionToken))
        ?.liveSessionId,
    ).toBe(replacement.record.id)
    expect(replacement.record.generation).toBe(2)
  })

  test('retries provider cleanup before completing terminal shutdown', async () => {
    const fixture = await createLiveAgentSessionCapabilityFixture()
    const repository = fixture.app.liveAgentSessionRepository
    const { liveSessionId: _liveSessionId, ...grant } = fixture.grant
    const created = await claimLiveAgentSessionProvisioning(repository, grant)
    await repository.markActive(created.record.id, 'dispatch-1')
    let closeAttempts = 0
    fixture.app.liveAgentRoomGateway = {
      getPublicUrl: () => 'ws://livekit.test',
      inspectRoom: async () => ({ roomExists: true, agentPresent: true }),
      ensureRoomAndAgent: async () => 'dispatch-1',
      mintStudentToken: async () => 'browser-token',
      closeRoom: async () => {
        closeAttempts += 1
        if (closeAttempts === 1)
          throw new Error('provider temporarily unavailable')
      },
    }

    await expect(
      endRehearsalLiveSession(fixture.app, fixture.grant.rehearsalId),
    ).rejects.toThrow('provider temporarily unavailable')
    expect(
      (await repository.findCurrent(fixture.grant.rehearsalId))?.status,
    ).toBe('ending')
    expect(await repository.resolve(created.liveAgentSessionToken)).toBeNull()

    await endRehearsalLiveSession(fixture.app, fixture.grant.rehearsalId)

    expect(closeAttempts).toBe(2)
    expect(
      await repository.findCurrent(fixture.grant.rehearsalId),
    ).toBeUndefined()
  })

  test('committed finalization survives failed LiveKit deletion and reconciliation retries only cleanup', async () => {
    const fixture = await createLiveAgentSessionCapabilityFixture()
    const { app, grant } = fixture
    const repository = app.liveAgentSessionRepository
    const created = await claimLiveAgentSessionProvisioning(repository, grant)
    await repository.markActive(created.record.id, 'dispatch-1')
    installRecordingLiveAgentRoomGateway(fixture)
    const closeRoom = vi.spyOn(app.liveAgentRoomGateway, 'closeRoom')
      .mockRejectedValueOnce(new Error('LiveKit unavailable'))
      .mockRejectedValueOnce(new Error('LiveKit still unavailable'))

    const completed = expectDomainResultValue(await finalizeRehearsal(
      app, grant.rehearsalId, grant.studentId, { confirmConversationEnd: true, answers: [] },
    ))
    expect(completed.lifecycleState).toBe(REHEARSAL_LIFECYCLE_STATE.COMPLETED)
    expect(await repository.resolve(created.liveAgentSessionToken)).toBeNull()
    expect((await repository.findCurrent(grant.rehearsalId))?.status)
      .toBe(LIVE_AGENT_SESSION_STATUS.ENDING)

    const readRehearsal = () => app.db.select().from(rehearsals)
      .where(eq(rehearsals.id, grant.rehearsalId)).get()
    const persisted = await readRehearsal()
    expect(persisted?.completedAt?.toISOString()).toBe(completed.completedAt)
    await endUnavailableRehearsalLiveSessions(app)
    expect((await repository.findCurrent(grant.rehearsalId))?.status)
      .toBe(LIVE_AGENT_SESSION_STATUS.ENDING)
    await endUnavailableRehearsalLiveSessions(app)
    await endUnavailableRehearsalLiveSessions(app)
    expect(closeRoom).toHaveBeenCalledTimes(3)
    expect(await repository.findCurrent(grant.rehearsalId)).toBeUndefined()
    expect(await readRehearsal()).toEqual(persisted)
  })

  test('archival also revokes access before deferring unavailable room cleanup', async () => {
    const fixture = await createLiveAgentSessionCapabilityFixture()
    const { app, grant } = fixture
    const repository = app.liveAgentSessionRepository
    const created = await claimLiveAgentSessionProvisioning(repository, grant)
    await repository.markActive(created.record.id, 'dispatch-1')
    installRecordingLiveAgentRoomGateway(fixture)
    vi.spyOn(app.liveAgentRoomGateway, 'closeRoom')
      .mockRejectedValueOnce(new Error('LiveKit unavailable'))

    const archived = expectDomainResultValue(await archiveRoom(app, grant.roomId))
    expect(archived.lifecycleState).toBe(ROOM_LIFECYCLE_STATE.ARCHIVED)
    expect(await repository.resolve(created.liveAgentSessionToken)).toBeNull()
    expect((await repository.findCurrent(grant.rehearsalId))?.status)
      .toBe(LIVE_AGENT_SESSION_STATUS.ENDING)
    await endUnavailableRehearsalLiveSessions(app)
    expect(await repository.findCurrent(grant.rehearsalId)).toBeUndefined()
  })

  test('deferring room cleanup never hides a failure to persist revocation', async () => {
    const { app, grant } = await createLiveAgentSessionCapabilityFixture()
    const failure = new Error('revocation failed')
    vi.spyOn(app.liveAgentSessionRepository, 'beginEndingCurrent')
      .mockRejectedValueOnce(failure)
    await expect(endRehearsalLiveSession(app, grant.rehearsalId, {
      deferFailedRoomClosure: true,
    })).rejects.toBe(failure)
  })

  test('rejects an expired capability', async () => {
    const fixture = await createLiveAgentSessionCapabilityFixture()
    let now = new Date('2026-08-22T12:00:00.000Z')
    const repository = new LiveAgentSessionRepository(
      fixture.db,
      () => now,
      () => 'expiring-token',
    )
    const { liveSessionId: _liveSessionId, ...grant } = fixture.grant
    const created = await claimLiveAgentSessionProvisioning(repository, grant)
    await repository.markActive(created.record.id, 'dispatch-1')
    now = new Date('2026-08-22T14:00:00.000Z')

    expect(await repository.resolve(created.liveAgentSessionToken)).toBeNull()
  })

  test('every attempt uses the published Room version after catalog updates', async () => {
    const fixture = await createLiveAgentSessionCapabilityFixture()
    installRecordingLiveAgentRoomGateway(fixture)
    const attachment = expectDomainResultValue(
      await acquireRehearsalLiveAttachment(
        fixture.app,
        fixture.grant.rehearsalId,
        fixture.grant.studentId,
      ),
    )
    const grant = {
      ...fixture.grant,
      liveSessionId: attachment.liveSessionId,
      liveKitRoomName: attachment.roomName,
    }

    const portugueseContext = expectDomainResultValue(
      await readLiveAgentSessionContext(fixture.app, grant),
    )
    expect(portugueseContext.liveSessionId).toBe(attachment.liveSessionId)
    expect(portugueseContext.setup).toEqual({
      profileId: VOICE_PROFILE.PORTUGUESE_MALE,
      profileVersion: 2,
      pipeline: {
        locale: 'pt-BR',
        stt: {
          provider: 'deepgram',
          model: 'flux-general-multi',
          languageHint: 'pt',
          connection: {
            timeoutMs: 10_000,
            maxRetry: 3,
            retryIntervalMs: 2_000,
          },
        },
        llm: {
          provider: 'deepseek',
          model: 'deepseek-flash',
          thinking: 'disabled',
          maxCompletionTokens: null,
          connection: { timeoutMs: 5_000, maxRetry: 1, retryIntervalMs: 500 },
        },
        tts: {
          provider: 'fish',
          model: 's3-pro-free',
          voiceId: '7f9e39457c094a1888826499ec7daa29',
          connection: {
            timeoutMs: 10_000,
            maxRetry: 3,
            retryIntervalMs: 2_000,
          },
        },
        turnHandling: {
          turnDetection: 'stt',
          interruption: 'vad',
          preemptiveGeneration: true,
          maxUnrecoverableErrors: 3,
        },
      },
    })

    const storedProfile = await fixture.db
      .select()
      .from(speechProfileVersions)
      .where(eq(speechProfileVersions.id, 'male-pt-br:v2'))
      .get()
    assert.ok(storedProfile)
    await fixture.db.transaction(async (transaction) => {
      await transaction
        .update(speechProfileVersions)
        .set({ current: false })
        .where(eq(speechProfileVersions.id, storedProfile.id))
        .run()
      await transaction
        .insert(speechProfileVersions)
        .values({
          ...storedProfile,
          id: 'male-pt-br:v3',
          version: 3,
          current: true,
          pipeline: {
            ...storedProfile.pipeline,
            llm: {
              ...storedProfile.pipeline.llm,
              connection: {
                ...storedProfile.pipeline.llm.connection,
                timeoutMs: 6_500,
              },
            },
          },
        })
        .run()
    })

    const reconnectedContext = expectDomainResultValue(
      await readLiveAgentSessionContext(fixture.app, grant),
    )
    expect(reconnectedContext.setup).toEqual(portugueseContext.setup)

    const retried = expectDomainResultValue(
      await acquireRehearsalLiveAttachment(
        fixture.app,
        fixture.grant.rehearsalId,
        fixture.grant.studentId,
        { replaceLiveSessionId: attachment.liveSessionId },
      ),
    )
    const nextAttemptContext = expectDomainResultValue(
      await readLiveAgentSessionContext(fixture.app, {
        ...grant,
        liveSessionId: retried.liveSessionId,
        liveKitRoomName: retried.roomName,
      }),
    )
    expect(nextAttemptContext.setup).toEqual(portugueseContext.setup)
    expect(nextAttemptContext.setup.pipeline.llm.connection.timeoutMs).toBe(
      5_000,
    )
  })

  test('a referenced attempt cannot lose its immutable speech version', async () => {
    const fixture = await createLiveAgentSessionCapabilityFixture()
    const claim = await claimLiveAgentSessionProvisioning(
      fixture.app.liveAgentSessionRepository,
      fixture.grant,
    )
    await assert.rejects(() =>
      fixture.db
        .delete(speechProfileVersions)
        .where(eq(speechProfileVersions.id, 'male-pt-br:v2'))
        .run(),
    )
    expectDomainResultValue(
      await readLiveAgentSessionContext(fixture.app, {
        ...fixture.grant,
        liveSessionId: claim.record.id,
      }),
    )
  })
})

describe('Live Session acquisition', () => {
  test('delayed simultaneous acquisitions share one claim and one dispatch', async () => {
    const fixture = await createLiveAgentSessionCapabilityFixture()
    const gateway = installRecordingLiveAgentRoomGateway(fixture, {
      holdProvisioning: true,
    })

    const first = acquireRehearsalLiveAttachment(
      fixture.app,
      fixture.grant.rehearsalId,
      fixture.grant.studentId,
    )
    await gateway.provisioningStarted
    const second = acquireRehearsalLiveAttachment(
      fixture.app,
      fixture.grant.rehearsalId,
      fixture.grant.studentId,
    )
    await new Promise((resolve) => setTimeout(resolve, 150))
    gateway.releaseProvisioning()

    const [firstAttachment, secondAttachment] = (
      await Promise.all([first, second])
    ).map(expectDomainResultValue)
    expect(secondAttachment!.liveSessionId).toBe(firstAttachment!.liveSessionId)
    expect(gateway.provisionedRoomNames).toHaveLength(1)
    expect(gateway.closedRoomNames).toEqual([])
    expect(
      (
        await fixture.app.liveAgentSessionRepository.findCurrent(
          fixture.grant.rehearsalId,
        )
      )?.status,
    ).toBe(LIVE_AGENT_SESSION_STATUS.ACTIVE)
  })

  test('independently constructed service instances coordinate through SQLite alone', async () => {
    const fixture = await createLiveAgentSessionCapabilityFixture()
    const gateway = installRecordingLiveAgentRoomGateway(fixture, {
      holdProvisioning: true,
    })
    const secondProcess = Object.create(fixture.app, {
      liveAgentSessionRepository: {
        value: new LiveAgentSessionRepository(fixture.db),
      },
    }) as typeof fixture.app

    const first = acquireRehearsalLiveAttachment(
      fixture.app,
      fixture.grant.rehearsalId,
      fixture.grant.studentId,
    )
    await gateway.provisioningStarted
    const second = acquireRehearsalLiveAttachment(
      secondProcess,
      fixture.grant.rehearsalId,
      fixture.grant.studentId,
    )
    await new Promise((resolve) => setTimeout(resolve, 150))
    gateway.releaseProvisioning()

    const [firstAttachment, secondAttachment] = (
      await Promise.all([first, second])
    ).map(expectDomainResultValue)
    expect(secondAttachment!.liveSessionId).toBe(firstAttachment!.liveSessionId)
    expect(gateway.provisionedRoomNames).toHaveLength(1)
  })

  test('an unauthorized contender gets no attachment and leaves the claim provisioning', async () => {
    const fixture = await createLiveAgentSessionCapabilityFixture()
    const contenderId = await insertLiveAgentFixtureStudent(fixture)
    const gateway = installRecordingLiveAgentRoomGateway(fixture, {
      holdProvisioning: true,
    })

    const owner = acquireRehearsalLiveAttachment(
      fixture.app,
      fixture.grant.rehearsalId,
      fixture.grant.studentId,
    )
    await gateway.provisioningStarted
    expectDomainResultError(
      await acquireRehearsalLiveAttachment(
        fixture.app,
        fixture.grant.rehearsalId,
        contenderId,
      ),
      RehearsalNotEnteredError,
    )
    expect(
      (
        await fixture.app.liveAgentSessionRepository.findCurrent(
          fixture.grant.rehearsalId,
        )
      )?.status,
    ).toBe(LIVE_AGENT_SESSION_STATUS.PROVISIONING)
    gateway.releaseProvisioning()

    expectDomainResultValue(await owner)
    expect(gateway.tokenIdentities).toEqual([
      `rehearsal-student:${fixture.grant.studentId}`,
    ])
    expect(gateway.closedRoomNames).toEqual([])
  })

  test('finalization during provisioning closes the late room and issues no attachment', async () => {
    const fixture = await createLiveAgentSessionCapabilityFixture()
    const gateway = installRecordingLiveAgentRoomGateway(fixture, {
      holdProvisioning: true,
    })

    const acquisition = acquireRehearsalLiveAttachment(
      fixture.app,
      fixture.grant.rehearsalId,
      fixture.grant.studentId,
    )
    await gateway.provisioningStarted
    expectDomainResultValue(
      await finalizeRehearsal(
        fixture.app,
        fixture.grant.rehearsalId,
        fixture.grant.studentId,
        { confirmConversationEnd: true, answers: [] },
      ),
    )
    gateway.releaseProvisioning()

    expectDomainResultError(
      await acquisition,
      RehearsalInteractionUnavailableError,
    )
    expect(gateway.tokenIdentities).toEqual([])
    expect(gateway.closedRoomNames.at(-1)).toBe(gateway.provisionedRoomNames[0])
    expect(
      await fixture.app.liveAgentSessionRepository.findCurrent(
        fixture.grant.rehearsalId,
      ),
    ).toBeUndefined()
  })

  test('a failed dispatch ends its claim so the next request provisions afresh', async () => {
    const fixture = await createLiveAgentSessionCapabilityFixture()
    const failing = installRecordingLiveAgentRoomGateway(fixture, {
      failProvisioning: true,
    })

    expectDomainResultError(
      await acquireRehearsalLiveAttachment(
        fixture.app,
        fixture.grant.rehearsalId,
        fixture.grant.studentId,
      ),
      LiveAgentSessionUnavailableError,
    )
    expect(failing.closedRoomNames).toEqual(failing.provisionedRoomNames)
    expect(
      await fixture.app.liveAgentSessionRepository.findCurrent(
        fixture.grant.rehearsalId,
      ),
    ).toBeUndefined()

    const healthy = installRecordingLiveAgentRoomGateway(fixture)
    const attachment = expectDomainResultValue(
      await acquireRehearsalLiveAttachment(
        fixture.app,
        fixture.grant.rehearsalId,
        fixture.grant.studentId,
      ),
    )
    const current = await fixture.app.liveAgentSessionRepository.findCurrent(
      fixture.grant.rehearsalId,
    )
    expect(current?.id).toBe(attachment.liveSessionId)
    expect(current?.generation).toBe(2)
    expect(healthy.provisionedRoomNames).toHaveLength(1)
  })

  test('restart recovery ends claims and terminations a dead process abandoned', async () => {
    const fixture = await createLiveAgentSessionCapabilityFixture()
    const gateway = installRecordingLiveAgentRoomGateway(fixture)
    const deadProcessRepository = new LiveAgentSessionRepository(
      fixture.db,
      () => new Date(Date.now() - 60_000),
    )
    const { liveSessionId: _liveSessionId, ...grant } = fixture.grant
    const abandoned = await claimLiveAgentSessionProvisioning(
      deadProcessRepository,
      grant,
    )

    expect(await endAbandonedRehearsalLiveSessions(fixture.app)).toBe(1)
    expect(gateway.closedRoomNames).toEqual([abandoned.record.liveKitRoomName])
    expect(
      await fixture.app.liveAgentSessionRepository.findCurrent(
        fixture.grant.rehearsalId,
      ),
    ).toBeUndefined()

    const abandonedEnding = await claimLiveAgentSessionProvisioning(
      deadProcessRepository,
      {
        ...grant,
        liveKitRoomName: `${grant.liveKitRoomName}-ending`,
      },
    )
    await deadProcessRepository.beginEndingExact(
      abandonedEnding.record.id,
      LIVE_AGENT_SESSION_STATUS.PROVISIONING,
    )
    const attachment = expectDomainResultValue(
      await acquireRehearsalLiveAttachment(
        fixture.app,
        fixture.grant.rehearsalId,
        fixture.grant.studentId,
      ),
    )
    expect(gateway.closedRoomNames).toContain(
      abandonedEnding.record.liveKitRoomName,
    )
    expect(attachment.liveSessionId).not.toBe(abandonedEnding.record.id)
    expect(
      await fixture.app.liveAgentSessionRepository.resolve(
        abandonedEnding.liveAgentSessionToken,
      ),
    ).toBeNull()
  })

  test('a fresh claim from another request is never treated as abandoned', async () => {
    const fixture = await createLiveAgentSessionCapabilityFixture()
    installRecordingLiveAgentRoomGateway(fixture)
    const { liveSessionId: _liveSessionId, ...grant } = fixture.grant
    await claimLiveAgentSessionProvisioning(
      fixture.app.liveAgentSessionRepository,
      grant,
    )

    expect(await endAbandonedRehearsalLiveSessions(fixture.app)).toBe(0)
    expect(
      (
        await fixture.app.liveAgentSessionRepository.findCurrent(
          fixture.grant.rehearsalId,
        )
      )?.status,
    ).toBe(LIVE_AGENT_SESSION_STATUS.PROVISIONING)
  })
})

describe('Live Session attempts', () => {
  async function acquireFirstLiveSessionAttempt() {
    const fixture = await createLiveAgentSessionCapabilityFixture()
    const gateway = installRecordingLiveAgentRoomGateway(fixture)
    const attachment = expectDomainResultValue(
      await acquireRehearsalLiveAttachment(
        fixture.app,
        fixture.grant.rehearsalId,
        fixture.grant.studentId,
      ),
    )
    const grant: LiveAgentSessionGrant = {
      ...fixture.grant,
      liveSessionId: attachment.liveSessionId,
      liveKitRoomName: attachment.roomName,
    }
    return { fixture, gateway, attachment, grant }
  }

  test('a reported failure is recorded, ends the attempt, and keeps the Rehearsal conversing', async () => {
    const { fixture, gateway, attachment, grant } =
      await acquireFirstLiveSessionAttempt()
    const failure = {
      stage: LIVE_AGENT_FAILURE_STAGE.LANGUAGE_MODEL,
      code: LIVE_AGENT_FAILURE_CODE.PROVIDER_UNAVAILABLE,
      outputStarted: true,
      correlationId: randomUUID(),
    }

    expect(
      expectDomainResultValue(
        await recordLiveAgentFailure(fixture.app, grant, failure),
      ),
    ).toEqual({ recorded: true })
    expect(
      expectDomainResultValue(
        await recordLiveAgentFailure(fixture.app, grant, failure),
      ),
    ).toEqual({ recorded: false })

    const stored = await fixture.db
      .select()
      .from(liveAgentSessionFailures)
      .where(
        eq(liveAgentSessionFailures.liveSessionId, attachment.liveSessionId),
      )
      .get()
    expect(stored).toMatchObject(failure)
    expect(gateway.closedRoomNames).toEqual([attachment.roomName])
    expect(
      await fixture.app.liveAgentSessionRepository.findCurrent(
        fixture.grant.rehearsalId,
      ),
    ).toBeUndefined()
    const rehearsal = await fixture.db
      .select()
      .from(rehearsals)
      .where(eq(rehearsals.id, fixture.grant.rehearsalId))
      .get()
    expect(rehearsal?.lifecycleState).toBe(REHEARSAL_LIFECYCLE_STATE.CONVERSING)

    const nextAttempt = expectDomainResultValue(
      await acquireRehearsalLiveAttachment(
        fixture.app,
        fixture.grant.rehearsalId,
        fixture.grant.studentId,
      ),
    )
    expect(nextAttempt.liveSessionId).not.toBe(attachment.liveSessionId)
    expect(
      (
        await fixture.app.liveAgentSessionRepository.findCurrent(
          fixture.grant.rehearsalId,
        )
      )?.generation,
    ).toBe(2)
  })

  test('a deliberate retry replaces the attached attempt; a stale retry leaves the current one', async () => {
    const { fixture, gateway, attachment } =
      await acquireFirstLiveSessionAttempt()

    const retried = expectDomainResultValue(
      await acquireRehearsalLiveAttachment(
        fixture.app,
        fixture.grant.rehearsalId,
        fixture.grant.studentId,
        { replaceLiveSessionId: attachment.liveSessionId },
      ),
    )
    expect(retried.liveSessionId).not.toBe(attachment.liveSessionId)
    expect(gateway.closedRoomNames).toEqual([attachment.roomName])
    expect(gateway.provisionedRoomNames).toHaveLength(2)

    const staleRetry = expectDomainResultValue(
      await acquireRehearsalLiveAttachment(
        fixture.app,
        fixture.grant.rehearsalId,
        fixture.grant.studentId,
        { replaceLiveSessionId: attachment.liveSessionId },
      ),
    )
    expect(staleRetry.liveSessionId).toBe(retried.liveSessionId)
    expect(gateway.provisionedRoomNames).toHaveLength(2)
  })

  test("the first runtime report names the attempt's Agent packages", async () => {
    const { fixture, grant } = await acquireFirstLiveSessionAttempt()

    expect(
      expectDomainResultValue(
        await recordLiveAgentRuntime(fixture.app, grant, {
          packages: { '@livekit/agents': '1.9.2' },
        }),
      ),
    ).toEqual({ recorded: true })
    expect(
      expectDomainResultValue(
        await recordLiveAgentRuntime(fixture.app, grant, {
          packages: { '@livekit/agents': '9.9.9' },
        }),
      ),
    ).toEqual({ recorded: false })

    const setup = await fixture.db
      .select()
      .from(liveAgentSessions)
      .where(eq(liveAgentSessions.id, grant.liveSessionId))
      .get()
    expect(setup?.agentRuntime).toEqual({ '@livekit/agents': '1.9.2' })
  })
})

describe('Live Session attempts whose Agent died', () => {
  test('an attempt is reused while its Agent may still be joining', async () => {
    const fixture = await createLiveAgentSessionCapabilityFixture()
    const gateway = installRecordingLiveAgentRoomGateway(fixture)
    const first = expectDomainResultValue(
      await acquireRehearsalLiveAttachment(
        fixture.app,
        fixture.grant.rehearsalId,
        fixture.grant.studentId,
      ),
    )
    gateway.loseAgent(first.roomName)

    const second = expectDomainResultValue(
      await acquireRehearsalLiveAttachment(
        fixture.app,
        fixture.grant.rehearsalId,
        fixture.grant.studentId,
      ),
    )
    expect(second.liveSessionId).toBe(first.liveSessionId)
    expect(gateway.closedRoomNames).toEqual([])
  })

  test('a room left without its Agent past the join grace is replaced by a new attempt', async () => {
    const fixture = await createLiveAgentSessionCapabilityFixture()
    const gateway = installRecordingLiveAgentRoomGateway(fixture)
    const first = expectDomainResultValue(
      await acquireRehearsalLiveAttachment(
        fixture.app,
        fixture.grant.rehearsalId,
        fixture.grant.studentId,
      ),
    )
    gateway.loseAgent(first.roomName)
    vi.setSystemTime(new Date(Date.now() + 60_000))

    const replacement = expectDomainResultValue(
      await acquireRehearsalLiveAttachment(
        fixture.app,
        fixture.grant.rehearsalId,
        fixture.grant.studentId,
      ),
    )
    expect(replacement.liveSessionId).not.toBe(first.liveSessionId)
    expect(gateway.closedRoomNames).toEqual([first.roomName])
    expect(gateway.provisionedRoomNames).toHaveLength(2)
  })
})
