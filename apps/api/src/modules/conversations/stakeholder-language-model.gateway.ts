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

// Bound the entire turn, including body reads after the provider sends headers.
const STAKEHOLDER_REPLY_TIMEOUT_MS = 30_000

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
  const deadline = AbortSignal.timeout(STAKEHOLDER_REPLY_TIMEOUT_MS)
  const signal = request.signal ? AbortSignal.any([deadline, request.signal]) : deadline
  const stream = await adapter.client.chat.completions.create(completionRequest, { signal })
  let completed = false
  for await (const chunk of stream) {
    const choice = chunk.choices[0]
    if (choice?.finish_reason) completed = choice.finish_reason === 'stop'
    const delta = choice?.delta.content
    if (delta) yield delta
  }
  signal.throwIfAborted()
  if (!completed) throw new Error('Stakeholder reply ended without a normal stop')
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
