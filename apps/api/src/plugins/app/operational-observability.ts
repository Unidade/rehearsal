import { monitorEventLoopDelay } from 'node:perf_hooks'
import fp from 'fastify-plugin'
import {
  httpStatusClassOf,
  OPERATIONAL_DURATION_METRIC,
  operationalMetrics,
} from '../../shared/observability/operational-metrics.js'
import { REQUEST_CORRELATION_HEADER } from '../../shared/observability/request-correlation.js'

/** Snapshots are cumulative, so a longer interval only lengthens the log gap. */
export const OPERATIONAL_METRICS_LOG_INTERVAL_MS = 5 * 60_000

const UNMATCHED_ROUTE = 'unmatched'

/**
 * Request-level runtime observability. Every response echoes the request's
 * correlation id, and every request records its duration under the route
 * template, so cardinality stays bounded by the route table. Snapshots go to
 * the application log only; no route exposes them.
 */
export default fp(
  async (fastify) => {
    fastify.addHook('onSend', async (request, reply, payload) => {
      reply.header(REQUEST_CORRELATION_HEADER, request.id)
      return payload
    })

    fastify.addHook('onResponse', async (request, reply) => {
      operationalMetrics.recordDuration(
        OPERATIONAL_DURATION_METRIC.HTTP_REQUEST,
        {
          route: request.routeOptions.url ?? UNMATCHED_ROUTE,
          statusClass: httpStatusClassOf(reply.statusCode),
        },
        reply.elapsedTime,
      )
    })

    const delay = monitorEventLoopDelay({ resolution: 20 })
    delay.enable()
    const logSnapshot = () => {
      const memory = process.memoryUsage()
      fastify.log.info(
        {
          operationalMetrics: operationalMetrics.snapshot(),
          runtime: {
            cpuMicros: process.cpuUsage(),
            rssBytes: memory.rss,
            heapUsedBytes: memory.heapUsed,
            eventLoopP99Ms: delay.count ? delay.percentile(99) / 1e6 : null,
          },
        },
        'operational metrics snapshot',
      )
      delay.reset()
    }
    const snapshotTimer = setInterval(
      logSnapshot,
      OPERATIONAL_METRICS_LOG_INTERVAL_MS,
    )
    snapshotTimer.unref()

    fastify.addHook('onClose', async () => {
      clearInterval(snapshotTimer)
      delay.disable()
      logSnapshot()
    })
  },
  { name: 'operational-observability' },
)
