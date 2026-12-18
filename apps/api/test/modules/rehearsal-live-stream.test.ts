import {
  seedTestRoom,
  seedTestRehearsal,
} from '../helpers/rehearsal-domain-fixtures'
import { randomUUID } from 'node:crypto'
import { hashPassword } from 'better-auth/crypto'
import { Result } from 'better-result'
import Fastify from 'fastify'
import { describe, expect, onTestFinished, test, vi } from 'vitest'
import { ROOM_LIFECYCLE_STATE } from '@rehearsal/shared'
import { account, user } from '../../src/db/auth.schema'
import {
  RehearsalLiveStreamNotFoundError,
  type RehearsalLiveEventCursor,
  type RehearsalLiveInvalidation,
} from '../../src/modules/rehearsals/rehearsal-live-events'
import {
  REHEARSAL_LIVE_STREAM_CLOSE_REASON,
  runRehearsalLiveStream,
  type RehearsalLiveStreamConnection,
  type RehearsalLiveStreamTiming,
} from '../../src/modules/rehearsals/rehearsal-live-stream'
import {
  buildRehearsalTestServer,
  seedAfterBootReconciliationCommit,
} from '../helpers/rehearsal-test-server'

const silentLogger = Fastify({ logger: false }).log

const FAST_REHEARSAL_LIVE_STREAM_TIMING: RehearsalLiveStreamTiming = {
  pollIntervalMs: 5,
  heartbeatIntervalMs: 60_000,
  sessionRevalidationIntervalMs: 60_000,
  backpressureLimitMs: 60_000,
}

const NO_INVALIDATION: RehearsalLiveInvalidation = {
  cursor: {
    roomLifecycleVersion: 0,
    rehearsalLifecycleVersion: 0,
    rehearsalFeedbackVersion: 0,
  },
  reasons: [],
}

class RecordingRehearsalLiveStreamConnection
  implements RehearsalLiveStreamConnection
{
  writableNeedDrain = false
  readonly chunks: string[] = []
  ended = false
  destroyed = false
  readonly #closeListeners: Array<() => void> = []

  write(chunk: string) {
    this.chunks.push(chunk)
    return !this.writableNeedDrain
  }

  end() {
    this.ended = true
  }

  destroy() {
    this.destroyed = true
  }

  once(_event: 'close', listener: () => void) {
    this.#closeListeners.push(listener)
  }

  disconnect() {
    for (const listener of this.#closeListeners) listener()
  }
}

function waitForRehearsalLiveStreamTicks(milliseconds: number) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds))
}

function startRecordedRehearsalLiveStream(
  options: {
    readInvalidations?: (
      cursor: RehearsalLiveEventCursor,
    ) => Promise<
      Result<RehearsalLiveInvalidation, RehearsalLiveStreamNotFoundError>
    >
    isSessionCurrent?: () => Promise<boolean>
    timing?: Partial<RehearsalLiveStreamTiming>
    initialInvalidation?: RehearsalLiveInvalidation
  } = {},
) {
  const connection = new RecordingRehearsalLiveStreamConnection()
  const cursors: RehearsalLiveEventCursor[] = []
  const stream = runRehearsalLiveStream({
    connection,
    cursor: NO_INVALIDATION.cursor,
    initialInvalidation: options.initialInvalidation ?? NO_INVALIDATION,
    readInvalidations: async (cursor) => {
      cursors.push(cursor)
      return options.readInvalidations
        ? options.readInvalidations(cursor)
        : Result.ok({ cursor, reasons: [] })
    },
    isSessionCurrent: options.isSessionCurrent ?? (async () => true),
    logger: silentLogger,
    timing: { ...FAST_REHEARSAL_LIVE_STREAM_TIMING, ...options.timing },
  })
  onTestFinished(() =>
    stream.close(REHEARSAL_LIVE_STREAM_CLOSE_REASON.SERVER_SHUTDOWN),
  )
  return { connection, cursors, stream }
}

describe('Rehearsal live stream', () => {
  test('polls one at a time and advances the cursor only past written events', async () => {
    let inFlight = 0
    let maximumInFlight = 0
    let version = 0
    const { connection, cursors, stream } = startRecordedRehearsalLiveStream({
      readInvalidations: async (cursor) => {
        inFlight += 1
        maximumInFlight = Math.max(maximumInFlight, inFlight)
        await waitForRehearsalLiveStreamTicks(20)
        inFlight -= 1
        if (version >= 2) return Result.ok({ cursor, reasons: [] })
        version += 1
        return Result.ok({
          cursor: {
            roomLifecycleVersion: 0,
            rehearsalLifecycleVersion: version,
            rehearsalFeedbackVersion: 0,
          },
          reasons: ['rehearsal_lifecycle_changed'],
        })
      },
    })

    try {
      await expect.poll(() => cursors.length, { timeout: 2_000 }).toBeGreaterThanOrEqual(3)
    } finally {
      stream.close(REHEARSAL_LIVE_STREAM_CLOSE_REASON.SERVER_SHUTDOWN)
    }

    expect(maximumInFlight).toBe(1)
    expect(
      cursors.slice(0, 3).map((cursor) => cursor.rehearsalLifecycleVersion),
    ).toEqual([0, 1, 2])
    expect(
      connection.chunks.filter((chunk) => chunk.startsWith('id: ')),
    ).toHaveLength(2)
    expect(connection.chunks.at(-1)).toContain('id: 0:2:0')
  })

  test('writes the initial invalidation before the first poll', async () => {
    const initialInvalidation: RehearsalLiveInvalidation = {
      cursor: {
        roomLifecycleVersion: 3,
        rehearsalLifecycleVersion: 4,
        rehearsalFeedbackVersion: 5,
      },
      reasons: [
        'room_lifecycle_changed',
        'rehearsal_lifecycle_changed',
        'rehearsal_feedback_changed',
      ],
    }
    const { connection, cursors } = startRecordedRehearsalLiveStream({
      initialInvalidation,
    })

    expect(connection.chunks[0]).toContain('event: rehearsal-reconnected')
    expect(connection.chunks[1]).toContain('id: 3:4:5')
    await waitForRehearsalLiveStreamTicks(30)
    expect(cursors[0]).toEqual(initialInvalidation.cursor)
  })

  test('a failing poll ends the stream without an unhandled rejection or a further poll', async () => {
    let polls = 0
    const { connection, stream } = startRecordedRehearsalLiveStream({
      readInvalidations: async () => {
        polls += 1
        throw new Error('SQLite is unavailable')
      },
    })

    expect(await stream.closed).toBe(
      REHEARSAL_LIVE_STREAM_CLOSE_REASON.POLL_FAILED,
    )
    await waitForRehearsalLiveStreamTicks(30)
    expect(polls).toBe(1)
    expect(connection.ended).toBe(true)
  })

  test('a refused poll ends the stream so the reconnect is answered by the route', async () => {
    const { connection, stream } = startRecordedRehearsalLiveStream({
      readInvalidations: async () =>
        Result.err(
          new RehearsalLiveStreamNotFoundError({ rehearsalId: 'gone' }),
        ),
    })

    expect(await stream.closed).toBe(
      REHEARSAL_LIVE_STREAM_CLOSE_REASON.STREAM_REFUSED,
    )
    expect(connection.ended).toBe(true)
  })

  test('an ended browser session closes the stream at its next revalidation', async () => {
    let sessionCurrent = true
    const { connection, stream } = startRecordedRehearsalLiveStream({
      isSessionCurrent: async () => sessionCurrent,
      timing: { sessionRevalidationIntervalMs: 10 },
    })

    await waitForRehearsalLiveStreamTicks(40)
    expect(connection.ended).toBe(false)
    sessionCurrent = false

    expect(await stream.closed).toBe(
      REHEARSAL_LIVE_STREAM_CLOSE_REASON.SESSION_ENDED,
    )
    expect(connection.ended).toBe(true)
  })

  test('a client that stops reading is not polled and is disconnected after the limit', async () => {
    const { connection, cursors, stream } = startRecordedRehearsalLiveStream({
      timing: { backpressureLimitMs: 50 },
    })
    await waitForRehearsalLiveStreamTicks(20)
    connection.writableNeedDrain = true
    const pollsBeforeBackpressure = cursors.length

    expect(await stream.closed).toBe(
      REHEARSAL_LIVE_STREAM_CLOSE_REASON.CLIENT_TOO_SLOW,
    )
    expect(cursors.length).toBeLessThanOrEqual(pollsBeforeBackpressure + 1)
    expect(connection.destroyed).toBe(true)
  })

  test('a disconnect stops polling and heartbeats', async () => {
    const { connection, cursors, stream } = startRecordedRehearsalLiveStream({
      timing: { heartbeatIntervalMs: 5 },
    })
    await waitForRehearsalLiveStreamTicks(30)
    connection.disconnect()
    expect(await stream.closed).toBe(
      REHEARSAL_LIVE_STREAM_CLOSE_REASON.CLIENT_DISCONNECTED,
    )
    const pollsAtDisconnect = cursors.length
    const chunksAtDisconnect = connection.chunks.length

    await waitForRehearsalLiveStreamTicks(30)
    expect(cursors.length).toBeLessThanOrEqual(pollsAtDisconnect + 1)
    expect(connection.chunks).toHaveLength(chunksAtDisconnect)
    expect(
      connection.chunks.some((chunk) => chunk.startsWith(': heartbeat')),
    ).toBe(true)
  })
})

describe('Rehearsal live stream route', () => {
  async function buildSignedInRehearsalStreamServer(
    timing: Partial<RehearsalLiveStreamTiming> = {},
  ) {
    const server = await buildRehearsalTestServer()
    const { app } = server
    app.rehearsalLiveStreams.timing = {
      ...app.rehearsalLiveStreams.timing,
      ...timing,
    }
    let closed = false
    onTestFinished(async () => {
      if (!closed) await server.closeRehearsalTestServer()
    })
    const now = new Date()
    const instructorId = randomUUID()
    const studentId = randomUUID()
    const roomId = randomUUID()
    const rehearsalId = randomUUID()
    const studentEmail = `${studentId}@example.com`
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
            email: studentEmail,
            emailVerified: true,
            role: 'student',
            createdAt: now,
            updatedAt: now,
          },
        ])
        .run()
      await app.db
        .insert(account)
        .values({
          id: randomUUID(),
          accountId: studentId,
          providerId: 'credential',
          userId: studentId,
          password: await hashPassword('student-password'),
          createdAt: now,
          updatedAt: now,
        })
        .run()
      await seedTestRoom(app.db, {
        id: roomId,
        instructorId,
        name: 'Stream room',
        invitationCode: `stream-${roomId}`,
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
        readyAt: now,
        createdAt: now,
        updatedAt: now,
      })
    })
    const signIn = await app.inject({
      method: 'POST',
      url: '/api/auth/sign-in/email',
      payload: { email: studentEmail, password: 'student-password' },
    })
    const cookie = [signIn.headers['set-cookie'] ?? []]
      .flat()
      .map((value) => value.split(';')[0])
      .join('; ')
    const address = await app.listen({ host: '127.0.0.1', port: 0 })
    async function openStream(lastEventId?: string) {
      const response = await fetch(
        `${address}/api/rehearsals/${rehearsalId}/events`,
        {
          headers: { cookie, ...(lastEventId && { 'last-event-id': lastEventId }) },
          signal: AbortSignal.timeout(10_000),
        },
      )
      expect(response.status).toBe(200)
      return response.body!.getReader()
    }

    return {
      app,
      cookie,
      rehearsalId,
      openStream,
      async closeServer() {
        closed = true
        await server.closeRehearsalTestServer()
      },
    }
  }

  async function readUntilRehearsalLiveStreamEnds(
    reader: ReadableStreamDefaultReader<Uint8Array>,
  ) {
    for (;;) {
      const { done } = await reader.read()
      if (done) return
    }
  }

  async function readUntilEvent(
    reader: ReadableStreamDefaultReader<Uint8Array>,
    expected: string,
  ) {
    const decoder = new TextDecoder()
    let text = ''
    while (!text.includes(expected)) {
      const { value, done } = await reader.read()
      if (done) throw new Error(`Event stream ended before sending ${expected}`)
      text += decoder.decode(value, { stream: true })
    }
    return text
  }

  test('closing one tab stops its polling and a reconnect replays missed events', async () => {
    const { app, cookie, rehearsalId, openStream } = await buildSignedInRehearsalStreamServer({
      pollIntervalMs: 20,
    })
    const registry = app.rehearsalLiveStreams
    const open = registry.open.bind(registry)
    const readFirstTab = vi.fn()
    vi.spyOn(registry, 'open').mockImplementationOnce((options) => {
      return open({
        ...options,
        readInvalidations: (cursor) => {
          readFirstTab()
          return options.readInvalidations(cursor)
        },
      })
    })

    const firstTab = await openStream()
    const secondTab = await openStream()
    const initialEvent = await readUntilEvent(firstTab, 'id: 0:1:0')
    expect(initialEvent).toContain('event: rehearsal-reconnected')
    await readUntilEvent(secondTab, 'id: 0:1:0')
    expect(registry.activeCount).toBe(2)
    await expect.poll(() => readFirstTab.mock.calls.length).toBeGreaterThan(0)

    await firstTab.cancel()
    await expect.poll(() => registry.activeCount).toBe(1)
    const readsAtClose = readFirstTab.mock.calls.length

    const start = await app.inject({
      method: 'POST',
      url: `/api/rehearsals/${rehearsalId}/start`,
      headers: { cookie },
      payload: { initialInteractionMode: 'text' },
    })
    expect(start.statusCode).toBe(201)
    await readUntilEvent(secondTab, 'id: 0:2:0')
    const reconnectedTab = await openStream('0:1:0')
    const replay = await readUntilEvent(reconnectedTab, 'id: 0:2:0')
    expect(replay).toContain('event: rehearsal-reconnected')
    expect(registry.activeCount).toBe(2)
    expect(readFirstTab).toHaveBeenCalledTimes(readsAtClose)
  })

  test('server shutdown ends an open stream and removes it from the registry', async () => {
    const server = await buildSignedInRehearsalStreamServer()
    const reader = await server.openStream()
    expect(server.app.rehearsalLiveStreams.activeCount).toBe(1)

    await server.closeServer()

    await expect(readUntilRehearsalLiveStreamEnds(reader)).resolves.toBeUndefined()
    expect(server.app.rehearsalLiveStreams.activeCount).toBe(0)
  })

  test('sign-out ends both tabs at their next session revalidation', async () => {
    const { app, cookie, openStream } = await buildSignedInRehearsalStreamServer({
      pollIntervalMs: 10,
      sessionRevalidationIntervalMs: 20,
    })
    const firstTab = await openStream()
    const secondTab = await openStream()
    expect(app.rehearsalLiveStreams.activeCount).toBe(2)

    const signOut = await app.inject({
      method: 'POST',
      url: '/api/auth/sign-out',
      headers: { cookie, origin: 'http://localhost:5173' },
      payload: {},
    })
    expect(signOut.statusCode).toBe(200)

    await Promise.all([firstTab, secondTab].map(readUntilRehearsalLiveStreamEnds))
    expect(app.rehearsalLiveStreams.activeCount).toBe(0)
  })
})
