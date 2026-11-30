import { Result } from 'better-result'
import type { FastifyInstance } from 'fastify'
import { getDeepSeekChatClient } from '../../shared/deepseek/deepseek-chat-client.js'
import { STAKEHOLDER_DEEPSEEK_MODEL } from '../../shared/deepseek/deepseek-models.js'
import { StakeholderModelNotConfiguredError } from './stakeholder-conversation-error.js'

/**
 * The one place the Stakeholder's model becomes something that can answer.
 * The turn service, the persona, and the transport never learn which provider
 * answered.
 */
export function resolveStakeholderModel(fastify: FastifyInstance) {
  if (!fastify.config.DEEPSEEK_API_KEY) return Result.err(new StakeholderModelNotConfiguredError())
  // The key comes from Fastify's validated config, never from an ambient
  // provider-specific environment variable the SDK would read on its own.
  return Result.ok({
    client: getDeepSeekChatClient(fastify.config.DEEPSEEK_API_KEY),
    model: STAKEHOLDER_DEEPSEEK_MODEL,
  })
}
