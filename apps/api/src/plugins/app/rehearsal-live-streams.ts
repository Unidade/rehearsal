import type { FastifyPluginAsync } from 'fastify'
import fp from 'fastify-plugin'
import {
  REHEARSAL_LIVE_STREAM_CLOSE_REASON,
  RehearsalLiveStreamRegistry,
} from '../../modules/rehearsals/rehearsal-live-stream.js'

declare module 'fastify' {
  interface FastifyInstance {
    rehearsalLiveStreams: RehearsalLiveStreamRegistry
  }
}

/** Owns this process's open Rehearsal SSE streams and ends them before the server closes. */
const rehearsalLiveStreamsPlugin: FastifyPluginAsync = async (fastify) => {
  const registry = new RehearsalLiveStreamRegistry()
  fastify.decorate('rehearsalLiveStreams', registry)
  fastify.addHook('preClose', () => registry.closeAll(REHEARSAL_LIVE_STREAM_CLOSE_REASON.SERVER_SHUTDOWN))
}

export default fp(rehearsalLiveStreamsPlugin, { name: 'rehearsal-live-streams' })
