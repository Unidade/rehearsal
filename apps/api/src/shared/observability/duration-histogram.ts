/** Inclusive upper bounds, in milliseconds, of the fixed duration buckets. */
export const DURATION_BUCKET_UPPER_BOUNDS_MS = [
  5, 10, 25, 50, 100, 250, 500, 1_000, 2_500, 5_000, 10_000, 30_000, 60_000,
] as const

/** Label of the bucket that holds every observation above the last bound. */
export const DURATION_OVERFLOW_BUCKET_LABEL = '+Inf'

export interface DurationHistogramSnapshot {
  count: number
  totalMs: number
  maxMs: number
  /** Observations per bucket, keyed by inclusive upper bound; not cumulative. */
  percentileUpperMs: { p50?: number; p95?: number; p99?: number }
  bucketCounts: Record<string, number>
}

/**
 * A fixed-bucket duration distribution. Memory is constant regardless of how
 * many observations it receives, so it can run for the life of the process.
 */
export class DurationHistogram {
  readonly #bucketCounts: number[] = Array.from(
    { length: DURATION_BUCKET_UPPER_BOUNDS_MS.length + 1 },
    () => 0,
  )
  #count = 0
  #totalMs = 0
  #maxMs = 0

  observe(durationMs: number): void {
    const value = Number.isFinite(durationMs) && durationMs > 0 ? durationMs : 0
    const boundIndex = DURATION_BUCKET_UPPER_BOUNDS_MS.findIndex(
      (bound) => value <= bound,
    )
    const bucket =
      boundIndex === -1 ? DURATION_BUCKET_UPPER_BOUNDS_MS.length : boundIndex
    this.#bucketCounts[bucket] = (this.#bucketCounts[bucket] ?? 0) + 1
    this.#count += 1
    this.#totalMs += value
    this.#maxMs = Math.max(this.#maxMs, value)
  }

  snapshot(): DurationHistogramSnapshot {
    const bucketCounts: Record<string, number> = {}
    DURATION_BUCKET_UPPER_BOUNDS_MS.forEach((bound, index) => {
      bucketCounts[String(bound)] = this.#bucketCounts[index] ?? 0
    })
    bucketCounts[DURATION_OVERFLOW_BUCKET_LABEL] =
      this.#bucketCounts[DURATION_BUCKET_UPPER_BOUNDS_MS.length] ?? 0
    const upper = (fraction: number) => {
      let remaining = Math.ceil(this.#count * fraction)
      for (const bound of DURATION_BUCKET_UPPER_BOUNDS_MS) {
        remaining -= bucketCounts[String(bound)] ?? 0
        if (remaining <= 0) return bound
      }
      return Math.ceil(this.#maxMs)
    }
    const percentileUpperMs: DurationHistogramSnapshot['percentileUpperMs'] = {}
    if (this.#count >= 2) percentileUpperMs.p50 = upper(0.5)
    if (this.#count >= 20) percentileUpperMs.p95 = upper(0.95)
    if (this.#count >= 100) percentileUpperMs.p99 = upper(0.99)
    return {
      percentileUpperMs,
      count: this.#count,
      totalMs: Math.round(this.#totalMs * 10) / 10,
      maxMs: Math.round(this.#maxMs * 10) / 10,
      bucketCounts,
    }
  }
}
