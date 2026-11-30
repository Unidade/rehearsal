import fp from 'fastify-plugin'

/**
 * Session and workspace JSON belongs to one signed-in user and is stale as
 * soon as the Rehearsal moves. No browser or intermediary may store it. A
 * route that sets its own policy, such as the SSE stream, keeps it.
 */
const API_RESPONSE_CACHE_CONTROL = 'private, no-store'

export default fp(async (fastify) => {
  fastify.addHook('onSend', async (request, reply) => {
    if (!request.url.startsWith('/api/')) return
    if (reply.hasHeader('cache-control')) return
    reply.header('Cache-Control', API_RESPONSE_CACHE_CONTROL)
  })
}, {
  name: 'api-cache-control',
})
