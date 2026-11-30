import * as openai from '@livekit/agents-plugin-openai';

/**
 * DeepSeek serves an OpenAI-compatible API, so the Stakeholder's replies go
 * through the LiveKit OpenAI plugin pointed at it.
 */
const DEEPSEEK_API_BASE_URL = 'https://api.deepseek.com';

/**
 * DeepSeek enables thinking by default, and its reasoning tokens arrive before
 * any text the Student can hear. A spoken turn cannot afford that pause, so
 * every request turns thinking off. The field is DeepSeek's own and the plugin
 * has no option for it, so it travels as extra request body.
 */
const DEEPSEEK_THINKING_DISABLED = { thinking: { type: 'disabled' } } as const;

type LiveAgentDeepSeekChatOptions = Parameters<openai.LLM['chat']>[0];

class LiveAgentDeepSeekLanguageModel extends openai.LLM {
  override chat(options: LiveAgentDeepSeekChatOptions) {
    const extraKwargs = options.extraKwargs ?? {};
    return super.chat({
      ...options,
      extraKwargs: {
        ...extraKwargs,
        extra_body: {
          ...(extraKwargs.extra_body as object | undefined),
          ...DEEPSEEK_THINKING_DISABLED,
        },
      },
    });
  }
}

export function createLiveAgentDeepSeekLanguageModel({
  model,
  apiKey,
  maxCompletionTokens,
  client,
}: {
  model: string;
  apiKey: string;
  maxCompletionTokens?: number;
  client?: openai.LLMOptions['client'];
}) {
  return new LiveAgentDeepSeekLanguageModel({
    model,
    apiKey,
    baseURL: DEEPSEEK_API_BASE_URL,
    ...(maxCompletionTokens === undefined ? {} : { maxCompletionTokens }),
    ...(client ? { client } : {}),
  });
}
