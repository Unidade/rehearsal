import OpenAI from 'openai'

/**
 * DeepSeek serves an OpenAI-compatible Chat Completions API and publishes no
 * JavaScript SDK of its own; its documentation calls it through the official
 * `openai` package pointed at this base URL.
 */
const DEEPSEEK_API_BASE_URL = 'https://api.deepseek.com'

/**
 * DeepSeek enables thinking by default, and its reasoning tokens arrive before
 * any reply text. Rehearsal turns are conversational and latency-bound, so
 * every request turns thinking off. The field is DeepSeek's own, so the
 * `openai` SDK does not type it; requests spread it into their body.
 */
export const DEEPSEEK_THINKING_DISABLED = { thinking: { type: 'disabled' } } as const

const deepSeekChatClientsByApiKey = new Map<string, OpenAI>()

/** One client per credential, so its connection pool is reused across requests. */
export function getDeepSeekChatClient(apiKey: string): OpenAI {
  let client = deepSeekChatClientsByApiKey.get(apiKey)
  if (!client) {
    client = new OpenAI({ apiKey, baseURL: DEEPSEEK_API_BASE_URL })
    deepSeekChatClientsByApiKey.set(apiKey, client)
  }
  return client
}
