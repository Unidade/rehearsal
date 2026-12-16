import {
  DurationHistogram,
  type DurationHistogramSnapshot,
} from './duration-histogram.js'

/**
 * Every series is keyed by its metric and by dimensions drawn only from the
 * closed value sets below. The registry also refuses to create more than
 * OPERATIONAL_SERIES_LIMIT series per kind, so a mislabelled dimension cannot
 * grow memory or log size.
 */

export const OPERATIONAL_DURATION_METRIC = {
  HTTP_REQUEST: 'http_request',
  SQLITE_PROBE: 'sqlite_probe',
  LIVEKIT_CALL: 'livekit_call',
  LIVE_AGENT_ATTACHMENT: 'live_agent_attachment',
  SQLITE_WRITER_QUEUE_WAIT: 'sqlite_writer_queue_wait',
  SQLITE_WRITE_TRANSACTION: 'sqlite_write_transaction',
} as const

export const OPERATIONAL_COUNTER_METRIC = {
  LIVE_AGENT_DISPATCH: 'live_agent_dispatch',
  SQLITE_BUSY_RETRY: 'sqlite_busy_retry',
} as const

export const LIVEKIT_CALL_OPERATION = {
  INSPECT_ROOM: 'inspect_room',
  ENSURE_ROOM_AND_AGENT: 'ensure_room_and_agent',
  CLOSE_ROOM: 'close_room',
} as const

export const LIVEKIT_CALL_OUTCOME = {
  OK: 'ok',
  /** Closing a room the provider no longer has; the desired end state already holds. */
  ALREADY_CLOSED: 'already_closed',
  ERROR: 'error',
} as const

export type LiveKitCallOperation =
  (typeof LIVEKIT_CALL_OPERATION)[keyof typeof LIVEKIT_CALL_OPERATION]
export type LiveKitCallOutcome =
  (typeof LIVEKIT_CALL_OUTCOME)[keyof typeof LIVEKIT_CALL_OUTCOME]

export const LIVE_AGENT_ATTACHMENT_OUTCOME = {
  ATTACHED: 'attached',
  /** Admission failed for a domain reason: not published, not conversing, not owner, not voice-enabled. */
  REFUSED: 'refused',
  /** The LiveKit or SQLite side failed, or another request kept the claim past the wait bound. */
  UNAVAILABLE: 'unavailable',
} as const

export type LiveAgentAttachmentOutcome =
  (typeof LIVE_AGENT_ATTACHMENT_OUTCOME)[keyof typeof LIVE_AGENT_ATTACHMENT_OUTCOME]

export const LIVE_AGENT_DISPATCH_RESULT = {
  CREATED: 'created',
  REUSED: 'reused',
} as const

export const SQLITE_WRITE_ATTEMPT_OUTCOME = {
  COMMITTED: 'committed',
  /** A busy or locked attempt that will be retried, or that exhausted its retries. */
  BUSY: 'busy',
  /** Expected domain refusal that rolled the transaction back by design. */
  ROLLED_BACK: 'rolled_back',
  FAILED: 'failed',
} as const

export const SQLITE_BUSY_CODE = {
  BUSY: 'SQLITE_BUSY',
  LOCKED: 'SQLITE_LOCKED',
} as const

export type SqliteBusyCode =
  (typeof SQLITE_BUSY_CODE)[keyof typeof SQLITE_BUSY_CODE]
export type SqliteWriteAttemptOutcome =
  (typeof SQLITE_WRITE_ATTEMPT_OUTCOME)[keyof typeof SQLITE_WRITE_ATTEMPT_OUTCOME]

export const HTTP_STATUS_CLASS = ['1xx', '2xx', '3xx', '4xx', '5xx'] as const

type ValueOf<T> = T[keyof T]
export type HttpStatusClass = (typeof HTTP_STATUS_CLASS)[number]

export interface OperationalDurationDimensions {
  [OPERATIONAL_DURATION_METRIC.SQLITE_PROBE]: { outcome: 'ok' | 'failed' }
  [OPERATIONAL_DURATION_METRIC.HTTP_REQUEST]: {
    /** The route template, or `unmatched`; never a concrete path or identifier. */
    route: string
    statusClass: HttpStatusClass
  }
  [OPERATIONAL_DURATION_METRIC.LIVEKIT_CALL]: {
    operation: ValueOf<typeof LIVEKIT_CALL_OPERATION>
    outcome: ValueOf<typeof LIVEKIT_CALL_OUTCOME>
  }
  [OPERATIONAL_DURATION_METRIC.LIVE_AGENT_ATTACHMENT]: {
    outcome: ValueOf<typeof LIVE_AGENT_ATTACHMENT_OUTCOME>
  }
  [OPERATIONAL_DURATION_METRIC.SQLITE_WRITER_QUEUE_WAIT]: Record<never, never>
  [OPERATIONAL_DURATION_METRIC.SQLITE_WRITE_TRANSACTION]: {
    outcome: ValueOf<typeof SQLITE_WRITE_ATTEMPT_OUTCOME>
  }
}

export interface OperationalCounterDimensions {
  [OPERATIONAL_COUNTER_METRIC.LIVE_AGENT_DISPATCH]: {
    result: ValueOf<typeof LIVE_AGENT_DISPATCH_RESULT>
  }
  [OPERATIONAL_COUNTER_METRIC.SQLITE_BUSY_RETRY]: {
    code: ValueOf<typeof SQLITE_BUSY_CODE>
  }
}

/** Maximum distinct series per kind; observations beyond it are counted, not stored. */
export const OPERATIONAL_SERIES_LIMIT = 256

export interface OperationalDurationSeriesSnapshot
  extends DurationHistogramSnapshot {
  metric: string
  dimensions: Record<string, string>
}

export interface OperationalCounterSeriesSnapshot {
  metric: string
  dimensions: Record<string, string>
  value: number
}

export interface OperationalMetricsSnapshot {
  durations: OperationalDurationSeriesSnapshot[]
  counters: OperationalCounterSeriesSnapshot[]
  /** Observations discarded because their series would exceed OPERATIONAL_SERIES_LIMIT. */
  droppedObservations: number
}

interface DurationSeries {
  metric: string
  dimensions: Record<string, string>
  histogram: DurationHistogram
}

interface CounterSeries {
  metric: string
  dimensions: Record<string, string>
  value: number
}

function copyDimensions(
  dimensions: Record<string, string>,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(dimensions).map(([name, value]) => [name, String(value)]),
  )
}

function seriesKey(metric: string, dimensions: Record<string, string>): string {
  return JSON.stringify([
    metric,
    Object.entries(dimensions).sort(([left], [right]) =>
      left.localeCompare(right),
    ),
  ])
}

export function httpStatusClassOf(statusCode: number): HttpStatusClass {
  const statusClass = Math.min(5, Math.max(1, Math.floor(statusCode / 100)))
  return HTTP_STATUS_CLASS[statusClass - 1] ?? '5xx'
}

/** Process-local, cumulative since boot. Each API process reports its own. */
export class OperationalMetricsRegistry {
  readonly #durations = new Map<string, DurationSeries>()
  readonly #counters = new Map<string, CounterSeries>()
  #droppedObservations = 0

  recordDuration<Metric extends keyof OperationalDurationDimensions>(
    metric: Metric,
    dimensions: OperationalDurationDimensions[Metric],
    durationMs: number,
  ): void {
    const labels = copyDimensions(dimensions)
    const key = seriesKey(metric, labels)
    let series = this.#durations.get(key)
    if (!series) {
      if (this.#durations.size >= OPERATIONAL_SERIES_LIMIT) {
        this.#droppedObservations += 1
        return
      }
      series = {
        metric,
        dimensions: labels,
        histogram: new DurationHistogram(),
      }
      this.#durations.set(key, series)
    }
    series.histogram.observe(durationMs)
  }

  incrementCounter<Metric extends keyof OperationalCounterDimensions>(
    metric: Metric,
    dimensions: OperationalCounterDimensions[Metric],
  ): void {
    const labels = copyDimensions(dimensions)
    const key = seriesKey(metric, labels)
    let series = this.#counters.get(key)
    if (!series) {
      if (this.#counters.size >= OPERATIONAL_SERIES_LIMIT) {
        this.#droppedObservations += 1
        return
      }
      series = { metric, dimensions: labels, value: 0 }
      this.#counters.set(key, series)
    }
    series.value += 1
  }

  snapshot(): OperationalMetricsSnapshot {
    return {
      durations: [...this.#durations.values()].map((series) => ({
        metric: series.metric,
        dimensions: { ...series.dimensions },
        ...series.histogram.snapshot(),
      })),
      counters: [...this.#counters.values()].map((series) => ({
        metric: series.metric,
        dimensions: { ...series.dimensions },
        value: series.value,
      })),
      droppedObservations: this.#droppedObservations,
    }
  }
}

/** The process-wide registry that every instrumented seam records into. */
export const operationalMetrics = new OperationalMetricsRegistry()
