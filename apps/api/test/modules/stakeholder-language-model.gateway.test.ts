import assert from 'node:assert/strict'
import { REHEARSAL_MESSAGE_ROLE } from '@rehearsal/shared'
import type { FastifyInstance } from 'fastify'
import { afterEach, test, vi } from 'vitest'
import { StakeholderReplyGenerationFailedError } from '../../src/modules/conversations/stakeholder-conversation-error'
import { generateReply } from '../../src/modules/conversations/stakeholder-language-model.gateway'
import { expectDomainResultError, expectDomainResultValue } from '../helpers/domain-result'

/**
 * The gateway talks to DeepSeek through the `openai` SDK, which calls the
 * global `fetch`. Each test answers that call itself, so no request leaves the
 * process. Every test uses its own key, because the SDK client is cached per
 * credential.
 */
let deepSeekTestKeySequence = 0

function buildStakeholderReplyTestServer() {
  deepSeekTestKeySequence += 1
  return { config: { AI_DEBUG: false, DEEPSEEK_API_KEY: `deepseek-test-key-${deepSeekTestKeySequence}` } } as FastifyInstance
}

function encodeDeepSeekStreamEvent(content: string, finishReason: string | null = null) {
  return `data: ${JSON.stringify({
    id: 'chatcmpl-test',
    object: 'chat.completion.chunk',
    created: 0,
    model: 'deepseek-flash',
    choices: [{ index: 0, delta: { content }, finish_reason: finishReason }],
  })}\n\n`
}

function respondWithDeepSeekStream(events: string[], failAfterEvents = false) {
  const encoder = new TextEncoder()
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const event of events) controller.enqueue(encoder.encode(event))
      if (failAfterEvents) controller.error(new Error('connection reset mid-stream'))
      else {
        controller.enqueue(encoder.encode('data: [DONE]\n\n'))
        controller.close()
      }
    },
  })
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } })
}

const stakeholderReplyRequest = {
  systemPrompt: 'Você é Ana.',
  history: [{ role: REHEARSAL_MESSAGE_ROLE.STAKEHOLDER, content: 'Olá, vamos começar?' }],
  utterance: 'Qual é o maior risco?',
}

afterEach(() => {
  vi.unstubAllGlobals()
})

test('streams a DeepSeek reply with the persona first and thinking disabled', async () => {
  const fetchDeepSeek = vi.fn<typeof fetch>(async () =>
    respondWithDeepSeekStream([encodeDeepSeekStreamEvent('O prazo'), encodeDeepSeekStreamEvent(' é o risco. ', 'stop')]),
  )
  vi.stubGlobal('fetch', fetchDeepSeek)

  const reply = expectDomainResultValue(await generateReply(buildStakeholderReplyTestServer(), stakeholderReplyRequest))

  assert.equal(reply, 'O prazo é o risco.')
  const [url, init] = fetchDeepSeek.mock.calls[0]!
  assert.equal(String(url), 'https://api.deepseek.com/chat/completions')
  const body = JSON.parse(String(init?.body))
  assert.equal(body.model, 'deepseek-flash')
  assert.equal(body.stream, true)
  assert.deepEqual(body.thinking, { type: 'disabled' })
  assert.deepEqual(body.messages, [
    { role: 'system', content: 'Você é Ana.' },
    { role: 'assistant', content: 'Olá, vamos começar?' },
    { role: 'user', content: 'Qual é o maior risco?' },
  ])
})

test('a stream that breaks after its first tokens fails instead of returning a partial reply', async () => {
  vi.stubGlobal('fetch', vi.fn<typeof fetch>(async () =>
    respondWithDeepSeekStream([encodeDeepSeekStreamEvent('O prazo')], true),
  ))

  expectDomainResultError(
    await generateReply(buildStakeholderReplyTestServer(), stakeholderReplyRequest),
    StakeholderReplyGenerationFailedError,
  )
})

test('a provider rejection is a generation failure, not an empty reply', async () => {
  vi.stubGlobal('fetch', vi.fn<typeof fetch>(async () =>
    Response.json({ error: { message: 'Authentication Fails', type: 'authentication_error' } }, { status: 401 }),
  ))

  expectDomainResultError(
    await generateReply(buildStakeholderReplyTestServer(), stakeholderReplyRequest),
    StakeholderReplyGenerationFailedError,
  )
})

test.each([null, 'length', 'content_filter'])('rejects incomplete text with finish reason %s', async (reason) => {
  vi.stubGlobal('fetch', vi.fn<typeof fetch>(async () =>
    respondWithDeepSeekStream([encodeDeepSeekStreamEvent('O prazo', reason)]),
  ))
  expectDomainResultError(
    await generateReply(buildStakeholderReplyTestServer(), stakeholderReplyRequest),
    StakeholderReplyGenerationFailedError,
  )
})
