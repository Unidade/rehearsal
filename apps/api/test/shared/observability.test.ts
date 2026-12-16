import { describe, expect, test } from 'vitest'
import {
  DURATION_BUCKET_UPPER_BOUNDS_MS,
  DURATION_OVERFLOW_BUCKET_LABEL,
  DurationHistogram,
} from '../../src/shared/observability/duration-histogram'
import {
  httpStatusClassOf,
  LIVE_AGENT_DISPATCH_RESULT,
  OPERATIONAL_COUNTER_METRIC,
  OPERATIONAL_DURATION_METRIC,
  OPERATIONAL_SERIES_LIMIT,
  OperationalMetricsRegistry,
} from '../../src/shared/observability/operational-metrics'
import { resolveRequestCorrelationId } from '../../src/shared/observability/request-correlation'

describe('DurationHistogram', () => {
  test('reports bucket upper bounds only with sufficient observations', () => {
    const histogram = new DurationHistogram()
    for (let index = 0; index < 20; index++) histogram.observe(12)
    expect(histogram.snapshot().percentileUpperMs).toEqual({p50: 25, p95: 25})
    for (let index = 0; index < 80; index++) histogram.observe(48)
    expect(histogram.snapshot().percentileUpperMs.p99).toBe(50)
  })

  test('places observations in inclusive buckets and keeps the overflow bucket', () => {
    const histogram = new DurationHistogram()
    histogram.observe(5)
    histogram.observe(5.1)
    histogram.observe(60_001)

    const snapshot = histogram.snapshot()
    expect(snapshot.count).toBe(3)
    expect(snapshot.bucketCounts['5']).toBe(1)
    expect(snapshot.bucketCounts['10']).toBe(1)
    expect(snapshot.bucketCounts[DURATION_OVERFLOW_BUCKET_LABEL]).toBe(1)
    expect(Object.keys(snapshot.bucketCounts)).toHaveLength(
      DURATION_BUCKET_UPPER_BOUNDS_MS.length + 1,
    )
    expect(snapshot.maxMs).toBe(60_001)
  })

  test('treats invalid durations as zero instead of corrupting the distribution', () => {
    const histogram = new DurationHistogram()
    histogram.observe(Number.NaN)
    histogram.observe(-4)

    const snapshot = histogram.snapshot()
    expect(snapshot.count).toBe(2)
    expect(snapshot.totalMs).toBe(0)
    expect(snapshot.bucketCounts['5']).toBe(2)
  })
})

describe('OperationalMetricsRegistry', () => {
  test('keys each duration series by metric and bounded dimensions', () => {
    const registry = new OperationalMetricsRegistry()
    registry.recordDuration(
      OPERATIONAL_DURATION_METRIC.HTTP_REQUEST,
      { route: '/api/health', statusClass: '2xx' },
      3,
    )
    registry.recordDuration(
      OPERATIONAL_DURATION_METRIC.HTTP_REQUEST,
      { route: '/api/health', statusClass: '2xx' },
      4,
    )
    registry.recordDuration(
      OPERATIONAL_DURATION_METRIC.HTTP_REQUEST,
      { route: '/api/health', statusClass: '5xx' },
      4,
    )

    const { durations } = registry.snapshot()
    expect(durations).toHaveLength(2)
    expect(durations[0]).toMatchObject({
      metric: OPERATIONAL_DURATION_METRIC.HTTP_REQUEST,
      dimensions: { route: '/api/health', statusClass: '2xx' },
      count: 2,
    })
  })

  test('counts counters per dimension value', () => {
    const registry = new OperationalMetricsRegistry()
    registry.incrementCounter(OPERATIONAL_COUNTER_METRIC.LIVE_AGENT_DISPATCH, {
      result: LIVE_AGENT_DISPATCH_RESULT.CREATED,
    })
    registry.incrementCounter(OPERATIONAL_COUNTER_METRIC.LIVE_AGENT_DISPATCH, {
      result: LIVE_AGENT_DISPATCH_RESULT.CREATED,
    })

    expect(registry.snapshot().counters).toEqual([
      {
        metric: OPERATIONAL_COUNTER_METRIC.LIVE_AGENT_DISPATCH,
        dimensions: { result: 'created' },
        value: 2,
      },
    ])
  })

  test('drops new series beyond the limit and counts the drop', () => {
    const registry = new OperationalMetricsRegistry()
    for (let index = 0; index < OPERATIONAL_SERIES_LIMIT + 3; index++) {
      registry.recordDuration(
        OPERATIONAL_DURATION_METRIC.HTTP_REQUEST,
        { route: `/route-${index}`, statusClass: '2xx' },
        1,
      )
    }

    const snapshot = registry.snapshot()
    expect(snapshot.durations).toHaveLength(OPERATIONAL_SERIES_LIMIT)
    expect(snapshot.droppedObservations).toBe(3)
  })

  test('maps status codes to status classes', () => {
    expect(httpStatusClassOf(200)).toBe('2xx')
    expect(httpStatusClassOf(404)).toBe('4xx')
    expect(httpStatusClassOf(503)).toBe('5xx')
  })
})

describe('resolveRequestCorrelationId', () => {
  test('keeps an inbound UUID', () => {
    expect(
      resolveRequestCorrelationId({ headers: { 'x-request-id': 'c4703537-824e-402f-b474-c7683eeedd10' } }),
    ).toBe('c4703537-824e-402f-b474-c7683eeedd10')
  })

  test('replaces malformed or oversized inbound ids with a fresh UUID', () => {
    const malformed = resolveRequestCorrelationId({
      headers: { 'x-request-id': 'bad id\nwith newline' },
    })
    const oversized = resolveRequestCorrelationId({
      headers: { 'x-request-id': 'a'.repeat(200) },
    })
    const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

    expect(malformed).toMatch(uuidPattern)
    expect(oversized).toMatch(uuidPattern)
  })

  test('generates a UUID when no id is sent', () => {
    const first = resolveRequestCorrelationId({ headers: {} })
    const second = resolveRequestCorrelationId({ headers: {} })
    expect(first).not.toBe(second)
  })
})
