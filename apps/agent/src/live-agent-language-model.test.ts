import { initializeLogger, llm } from '@livekit/agents';
import { describe, expect, it, vi } from 'vitest';
import { createLiveAgentDeepSeekLanguageModel } from './live-agent-language-model.ts';

initializeLogger({ pretty: false, level: 'silent' });

function buildRecordingDeepSeekClient() {
  const create = vi.fn(async () => ({
    async *[Symbol.asyncIterator]() {
      yield {
        id: 'chatcmpl-test',
        choices: [
          { index: 0, delta: { role: 'assistant', content: 'O prazo.' }, finish_reason: 'stop' },
        ],
      };
    },
  }));
  return { create, client: { chat: { completions: { create } } } };
}

describe('createLiveAgentDeepSeekLanguageModel', () => {
  it('asks DeepSeek for the configured model with thinking disabled', async () => {
    const { create, client } = buildRecordingDeepSeekClient();
    const languageModel = createLiveAgentDeepSeekLanguageModel({
      model: 'deepseek-flash',
      apiKey: 'deepseek-test-key',
      client: client as never,
    });
    const chatCtx = llm.ChatContext.empty();
    chatCtx.addMessage({ role: 'user', content: 'Qual é o maior risco?' });

    let reply = '';
    for await (const chunk of languageModel.chat({ chatCtx })) reply += chunk.delta?.content ?? '';

    expect(reply).toBe('O prazo.');
    expect(create).toHaveBeenCalledOnce();
    expect(create.mock.calls[0]).toEqual([
      expect.objectContaining({ model: 'deepseek-flash', thinking: { type: 'disabled' } }),
      expect.anything(),
    ]);
  });
});
