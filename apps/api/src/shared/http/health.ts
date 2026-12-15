import {
  operationalMetrics,
  OPERATIONAL_DURATION_METRIC,
} from '../observability/operational-metrics.js'
import type { FastifyInstance } from 'fastify'

export async function getHealthStatus(fastify: FastifyInstance) {
  const started = performance.now()
  let outcome: 'ok' | 'failed' = 'failed'
  try {
    await fastify.databaseClient.execute('SELECT 1')
    outcome = 'ok'
    return {
      statusCode: 200,
      payload: {
        ok: true,
        database: 'up',
      },
    }
  } catch (error) {
    fastify.log.warn({ err: error }, 'health check database probe failed')
    return {
      statusCode: 503,
      payload: {
        ok: false,
        database: 'down',
      },
    }
  } finally {
    operationalMetrics.recordDuration(
      OPERATIONAL_DURATION_METRIC.SQLITE_PROBE,
      { outcome },
      performance.now() - started,
    )
  }
}
