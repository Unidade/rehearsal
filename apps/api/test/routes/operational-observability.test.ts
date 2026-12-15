import { expect, onTestFinished, test } from 'vitest'
import {
  OPERATIONAL_DURATION_METRIC,
  operationalMetrics,
  type OperationalDurationSeriesSnapshot,
} from '../../src/shared/observability/operational-metrics'
import Fastify from 'fastify'
import observability from '../../src/plugins/app/operational-observability'

function findHttpSeries(
  route: string,
  statusClass: string,
): OperationalDurationSeriesSnapshot | undefined {
  return operationalMetrics
    .snapshot()
    .durations.find(
      (series) =>
        series.metric === OPERATIONAL_DURATION_METRIC.HTTP_REQUEST &&
        series.dimensions.route === route &&
        series.dimensions.statusClass === statusClass,
    )
}

test('every response carries a correlation id and requests record route-level durations', async () => {
  const app = Fastify()
  onTestFinished(() => app.close())
  await app.register(observability)
  app.get('/api/health', async () => ({ ok: true }))
  app.get('/api/rooms/:id', async (_, reply) => reply.code(401).send())

  const health = await app.inject({ method: 'GET', url: '/api/health' })
  expect(health.headers['x-request-id']).toEqual(expect.any(String))
  expect(health.headers['x-request-id']).not.toHaveLength(0)

  const unmatched = await app.inject({
    method: 'GET',
    url: '/api/no-such-route',
  })
  expect(unmatched.statusCode).toBe(404)
  await app.inject({ method: 'GET', url: '/api/rooms/unique-room' })
  expect(findHttpSeries('/api/rooms/:id', '4xx')?.count).toBe(1)
  expect(findHttpSeries('/api/rooms/unique-room', '4xx')).toBeUndefined()
  expect(unmatched.headers['x-request-id']).toEqual(expect.any(String))

  const healthSeries = findHttpSeries('/api/health', '2xx')
  expect(healthSeries?.count).toBeGreaterThanOrEqual(1)
  expect(findHttpSeries('unmatched', '4xx')?.count).toBeGreaterThanOrEqual(1)
})
