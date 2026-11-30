import type { FastifyPluginAsync } from 'fastify'
import fp from 'fastify-plugin'
import {
  createFishSpeechPreviewGateway,
  type LiveAgentSpeechPreviewGateway,
} from '../../modules/live-agent/fish-speech-preview.gateway.js'
import { LiveAgentSessionRepository } from '../../modules/live-agent/live-agent-session.repository.js'
import {
  createLiveAgentRoomGateway,
  findMissingLiveAgentConfiguration,
  type LiveAgentRoomGateway,
  type LiveAgentRoomGatewayConfiguration,
} from '../../modules/live-agent/livekit.gateway.js'

declare module 'fastify' {
  interface FastifyInstance {
    liveAgentRoomGateway: LiveAgentRoomGateway
    liveAgentSessionRepository: LiveAgentSessionRepository
    liveAgentSpeechPreviewGateway: LiveAgentSpeechPreviewGateway
  }
}

/**
 * Checks the LiveKit configuration once, at boot.
 *
 * The gateway refuses a Rehearsal with a 503 when a credential is missing, but
 * that only surfaces when a Student is already trying to start — so a
 * production deployment fails here instead, before it accepts any traffic.
 * Outside production the miss is a warning: local work on Rooms, Activities,
 * and the typed conversation needs no LiveKit project at all.
 */
const liveAgentPlugin: FastifyPluginAsync = async (fastify) => {
  const configuration: LiveAgentRoomGatewayConfiguration = {
    publicUrl: fastify.config.LIVEKIT_URL,
    serverUrl: fastify.config.LIVEKIT_SERVER_URL,
    apiKey: fastify.config.LIVEKIT_API_KEY,
    apiSecret: fastify.config.LIVEKIT_API_SECRET,
  }
  const missing = findMissingLiveAgentConfiguration(configuration)

  if (missing.length > 0) {
    const report = missing.join(', ')
    if (process.env.NODE_ENV === 'production') {
      throw new Error(`the live agent requires ${report}`)
    }
    fastify.log.warn(
      { missing },
      'live agent is not configured; spoken Rehearsals will be refused (set these in apps/api/.env)',
    )
  }

  fastify.decorate(
    'liveAgentSessionRepository',
    new LiveAgentSessionRepository(fastify.db),
  )
  fastify.decorate(
    'liveAgentRoomGateway',
    createLiveAgentRoomGateway(configuration, fastify.log),
  )
  // Without a Fish key, voice previews answer 503 and nothing else changes.
  fastify.decorate(
    'liveAgentSpeechPreviewGateway',
    createFishSpeechPreviewGateway(fastify.config.FISH_API_KEY),
  )
}

export default fp(liveAgentPlugin, {
  name: 'live-agent',
  dependencies: ['@fastify/env', 'database'],
})
