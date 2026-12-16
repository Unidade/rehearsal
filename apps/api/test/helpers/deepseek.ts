import { randomUUID } from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import { onTestFinished, vi } from 'vitest'

// Autoloaded routes use native imports outside Vitest's module graph.
// Stub fetch before the SDK caches a client for this test's unique key.
export function stubDeepSeekClient(app: FastifyInstance, respond: typeof fetch) {
  const apiKey = randomUUID()
  app.config.DEEPSEEK_API_KEY = apiKey
  vi.stubGlobal('fetch', respond)
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  return apiKey
}

export function stubStakeholderReplies(app: FastifyInstance) {
  return stubDeepSeekClient(app, async (_, init) => {
    const { messages } = JSON.parse(String(init?.body))
    const content = `Reply to: ${messages.at(-1).content}`
    const chunk = { choices: [{ delta: { content }, finish_reason: 'stop' }] }
    return new Response(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`, {
      headers: { 'content-type': 'text/event-stream' },
    })
  })
}
