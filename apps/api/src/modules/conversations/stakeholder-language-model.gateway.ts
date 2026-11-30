import { REHEARSAL_MESSAGE_ROLE, type RehearsalMessageRole } from '@rehearsal/shared'
import { Result } from 'better-result'
import type { FastifyInstance } from 'fastify'
import type { ChatCompletionCreateParamsStreaming, ChatCompletionMessageParam } from 'openai/resources/chat/completions'
import { DEEPSEEK_THINKING_DISABLED } from '../../shared/deepseek/deepseek-chat-client.js'
import {
  StakeholderReplyGenerationFailedError,
  type StakeholderModelNotConfiguredError,
} from './stakeholder-conversation-error.js'
import { resolveStakeholderModel } from './stakeholder-model.js'

export const DEFAULT_SYSTEM_PROMPT =
  'Você é uma stakeholder simulada. Responda sempre em Português Brasileiro de forma concisa e consistente com o cenário.'

/**
 * A stored turn, in the direction the model reads it. `system` rows are folded
 * into the user side, because a stored system note is context for the reply,
 * not an instruction from the operator.
 */
export interface HistoryTurn {
  role: RehearsalMessageRole
  content: string
}

function toMessages(systemPrompt: string, history: HistoryTurn[], utterance: string): ChatCompletionMessageParam[] {
  return [
    { role: 'system', content: systemPrompt },
    ...history.map((turn): ChatCompletionMessageParam => ({
      role: turn.role === REHEARSAL_MESSAGE_ROLE.STAKEHOLDER ? 'assistant' : 'user',
      content: turn.role === REHEARSAL_MESSAGE_ROLE.SYSTEM ? `[sistema] ${turn.content}` : turn.content,
    })),
    { role: 'user', content: utterance },
  ]
}

type StakeholderModelAdapter = Extract<ReturnType<typeof resolveStakeholderModel>, { status: 'ok' }>['value']

export interface ReplyRequest {
  systemPrompt?: string | null
  history: HistoryTurn[]
  utterance: string
  signal?: AbortSignal
}

/**
 * Stream the Simulated Stakeholder's reply token by token.
 *
 * The caller writes the first sentence out before the model has finished
 * generating, which is the whole reason this streams rather than returning a
 * finished string: in a live conversation, time to first token is what the
 * Student feels.
 */
async function* streamReply(
  adapter: StakeholderModelAdapter,
  request: ReplyRequest,
): AsyncGenerator<string> {
  const completionRequest: ChatCompletionCreateParamsStreaming & typeof DEEPSEEK_THINKING_DISABLED = {
    model: adapter.model,
    messages: toMessages(request.systemPrompt ?? DEFAULT_SYSTEM_PROMPT, request.history, request.utterance),
    stream: true,
    ...DEEPSEEK_THINKING_DISABLED,
  }
  // A provider failure throws, before or during the stream. The SDK aborts the
  // HTTP request with the caller's signal.
  const stream = await adapter.client.chat.completions.create(completionRequest, { signal: request.signal })
  for await (const chunk of stream) {
    const delta = chunk.choices[0]?.delta.content
    if (delta) yield delta
  }
}

export async function generateReply(
  fastify: FastifyInstance,
  request: ReplyRequest,
): Promise<Result<string, StakeholderModelNotConfiguredError | StakeholderReplyGenerationFailedError>> {
  if (fastify.config.AI_DEBUG) return Result.ok(`Resposta simulada para: ${request.utterance}`)
  const adapterResult = resolveStakeholderModel(fastify)
  if (adapterResult.isErr()) return adapterResult
  // The reply is returned only once the stream has finished, so a stream that
  // fails after its first tokens yields an error, never a truncated reply.
  return Result.tryPromise({
    try: async () => {
      let reply = ''
      for await (const chunk of streamReply(adapterResult.value, request)) reply += chunk
      return reply.trim()
    },
    catch: (cause) => new StakeholderReplyGenerationFailedError({ cause }),
  })
}
