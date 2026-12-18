import type { Result } from 'better-result'
import type { FastifyBaseLogger } from 'fastify'
import {
  encodeRehearsalLiveEventCursor,
  type RehearsalLiveEventCursor,
  type RehearsalLiveInvalidation,
  type RehearsalLiveStreamNotFoundError,
} from './rehearsal-live-events.js'

export type RehearsalLiveStreamTiming = {
  /** Between the end of one journal poll and the start of the next; polls never overlap. */
  pollIntervalMs: number
  heartbeatIntervalMs: number
  /** How often the browser session behind the stream is checked again. */
  sessionRevalidationIntervalMs: number
  /** How long a client may leave the socket buffer full before it is disconnected. */
  backpressureLimitMs: number
}

const REHEARSAL_LIVE_STREAM_TIMING: RehearsalLiveStreamTiming = {
  pollIntervalMs: 1_000,
  heartbeatIntervalMs: 15_000,
  sessionRevalidationIntervalMs: 30_000,
  backpressureLimitMs: 30_000,
}

export const REHEARSAL_LIVE_STREAM_CLOSE_REASON = {
  CLIENT_DISCONNECTED: 'client_disconnected',
  STREAM_REFUSED: 'stream_refused',
  POLL_FAILED: 'poll_failed',
  SESSION_ENDED: 'session_ended',
  CLIENT_TOO_SLOW: 'client_too_slow',
  SERVER_SHUTDOWN: 'server_shutdown',
} as const

export type RehearsalLiveStreamCloseReason =
  typeof REHEARSAL_LIVE_STREAM_CLOSE_REASON[keyof typeof REHEARSAL_LIVE_STREAM_CLOSE_REASON]

/** The part of a Node response an SSE stream writes to; `ServerResponse` satisfies it. */
export interface RehearsalLiveStreamConnection {
  readonly writableNeedDrain: boolean
  write(chunk: string): boolean
  end(): unknown
  destroy(): unknown
  once(event: 'close', listener: () => void): unknown
}

export type RehearsalLiveStream = {
  /** Ends the stream; idempotent. */
  close(reason: RehearsalLiveStreamCloseReason): void
  /** Settles once the stream has stopped and holds no timer. */
  closed: Promise<RehearsalLiveStreamCloseReason>
}

/**
 * Runs one Student's invalidation stream over an already-open SSE response.
 *
 * The journal cursor is the only state. Polls run one at a time; a refused or
 * failing poll, an ended browser session, a client that stops reading, and
 * server shutdown all end the stream instead of leaving a timer or a rejected
 * promise behind. The browser reconnects with `Last-Event-ID`, so ending a
 * stream never loses an invalidation: the cursor advances only for events
 * already written to the socket.
 */
export function runRehearsalLiveStream(options: {
  connection: RehearsalLiveStreamConnection
  cursor: RehearsalLiveEventCursor
  /** Already read by the route before the stream opened; written immediately when it has reasons. */
  initialInvalidation: RehearsalLiveInvalidation
  readInvalidations(cursor: RehearsalLiveEventCursor): Promise<Result<RehearsalLiveInvalidation, RehearsalLiveStreamNotFoundError>>
  isSessionCurrent(): Promise<boolean>
  logger: FastifyBaseLogger
  timing: RehearsalLiveStreamTiming
}): RehearsalLiveStream {
  const { connection, logger, timing } = options
  let cursor = options.cursor
  let pollTimer: NodeJS.Timeout | undefined
  let closeReason: RehearsalLiveStreamCloseReason | undefined
  let resolveClosed: (reason: RehearsalLiveStreamCloseReason) => void = () => undefined
  const closed = new Promise<RehearsalLiveStreamCloseReason>((resolve) => { resolveClosed = resolve })
  let nextHeartbeatAt = performance.now() + timing.heartbeatIntervalMs
  let nextSessionRevalidationAt = performance.now() + timing.sessionRevalidationIntervalMs
  let blockedSince: number | null = null

  const close = (reason: RehearsalLiveStreamCloseReason) => {
    if (closeReason) return
    closeReason = reason
    clearTimeout(pollTimer)
    if (reason === REHEARSAL_LIVE_STREAM_CLOSE_REASON.CLIENT_TOO_SLOW) connection.destroy()
    else if (reason !== REHEARSAL_LIVE_STREAM_CLOSE_REASON.CLIENT_DISCONNECTED) connection.end()
    resolveClosed(reason)
  }
  connection.once('close', () => close(REHEARSAL_LIVE_STREAM_CLOSE_REASON.CLIENT_DISCONNECTED))

  const writeInvalidation = (invalidation: RehearsalLiveInvalidation) => {
    cursor = invalidation.cursor
    connection.write(`id: ${encodeRehearsalLiveEventCursor(cursor)}\n`
      + 'event: rehearsal-invalidation\n'
      + `data: ${JSON.stringify(invalidation)}\n\n`)
  }

  const pollOnce = async () => {
    const now = performance.now()
    if (now >= nextSessionRevalidationAt) {
      if (!(await options.isSessionCurrent())) return close(REHEARSAL_LIVE_STREAM_CLOSE_REASON.SESSION_ENDED)
      nextSessionRevalidationAt = now + timing.sessionRevalidationIntervalMs
    }
    if (closeReason) return
    // A full socket buffer means the client is not reading. Skipping the poll
    // keeps the cursor where the client last received, so nothing is lost.
    if (connection.writableNeedDrain) {
      blockedSince ??= now
      if (now - blockedSince >= timing.backpressureLimitMs) close(REHEARSAL_LIVE_STREAM_CLOSE_REASON.CLIENT_TOO_SLOW)
      return
    }
    blockedSince = null
    const invalidationResult = await options.readInvalidations(cursor)
    if (closeReason) return
    if (invalidationResult.isErr()) {
      logger.warn({ err: invalidationResult.error }, 'Rehearsal live stream ended after a refused poll')
      return close(REHEARSAL_LIVE_STREAM_CLOSE_REASON.STREAM_REFUSED)
    }
    if (invalidationResult.value.reasons.length > 0) writeInvalidation(invalidationResult.value)
    if (performance.now() >= nextHeartbeatAt) {
      connection.write(': heartbeat\n\n')
      nextHeartbeatAt = performance.now() + timing.heartbeatIntervalMs
    }
  }

  const runScheduledPoll = async () => {
    try {
      await pollOnce()
    } catch (error) {
      logger.error({ err: error }, 'Rehearsal live stream poll failed')
      return close(REHEARSAL_LIVE_STREAM_CLOSE_REASON.POLL_FAILED)
    }
    schedulePoll()
  }

  function schedulePoll() {
    if (closeReason) return
    pollTimer = setTimeout(() => void runScheduledPoll(), timing.pollIntervalMs)
  }

  // Refetch once whenever a connection is established, even if no event was
  // missed. This is what makes a server restart harmless to browser state.
  connection.write('event: rehearsal-reconnected\ndata: {}\n\n')
  if (options.initialInvalidation.reasons.length > 0) writeInvalidation(options.initialInvalidation)
  schedulePoll()
  return { close, closed }
}

type RehearsalLiveStreamOptions = Parameters<typeof runRehearsalLiveStream>[0]

/**
 * Every stream this process has open. A hijacked response is never idle, so
 * the server could not close while one is open; shutdown ends them first and
 * browsers reconnect to the next process.
 */
export class RehearsalLiveStreamRegistry {
  timing: RehearsalLiveStreamTiming = { ...REHEARSAL_LIVE_STREAM_TIMING }
  readonly #openStreams = new Set<RehearsalLiveStream>()

  get activeCount() {
    return this.#openStreams.size
  }

  open(options: Omit<RehearsalLiveStreamOptions, 'timing'>) {
    const stream = runRehearsalLiveStream({ ...options, timing: this.timing })
    this.#openStreams.add(stream)
    void stream.closed.then(() => this.#openStreams.delete(stream))
    return stream
  }

  async closeAll(reason: RehearsalLiveStreamCloseReason) {
    const streams = [...this.#openStreams]
    for (const stream of streams) stream.close(reason)
    await Promise.all(streams.map((stream) => stream.closed))
  }
}
