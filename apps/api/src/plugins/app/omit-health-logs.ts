import fp from 'fastify-plugin'

const HEALTH_PATHS = new Set(['/api/health'])

export default fp(async (fastify) => {
  if (process.env.LOG_HEALTH_ENDPOINTS === 'true') return

  fastify.addHook('onRequest', async (request) => {
    if (HEALTH_PATHS.has(request.url)) {
      request.log = request.log.child({}, { level: 'silent' })
    }
  })
})
