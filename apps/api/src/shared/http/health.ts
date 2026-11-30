import type { FastifyInstance } from 'fastify'

export async function getHealthStatus(fastify: FastifyInstance) {
  try {
    await fastify.databaseClient.execute('SELECT 1')
    return {
      statusCode: 200,
      payload: {
        ok: true,
        database: 'up'
      }
    }
  } catch (error) {
    fastify.log.warn({ err: error }, 'health check database probe failed')
    return {
      statusCode: 503,
      payload: {
        ok: false,
        database: 'down'
      }
    }
  }
}
