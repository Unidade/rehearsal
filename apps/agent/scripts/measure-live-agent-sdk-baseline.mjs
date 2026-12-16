import { performance } from 'node:perf_hooks';
import { writeFile } from 'node:fs/promises';
import { initializeLogger, llm } from '@livekit/agents';
import { buildStakeholderPersona } from '@rehearsal/shared';
import { createLiveAgentDeepSeekLanguageModel } from '../src/live-agent-language-model.ts';

initializeLogger({ pretty: false, level: 'error' });
const startedAt = new Date().toISOString();
const persona = buildStakeholderPersona({
  name: 'Marcos',
  description: 'Gerente de uma clínica pequena.',
  systemPrompt:
    'Você coordena o agendamento de consultas por telefone e planilhas. Descreva problemas concretos quando perguntado, sem inventar requisitos técnicos.',
}, 'pt-BR');
const questions = [
  'Qual é o maior problema no agendamento hoje?',
  'Quem precisa usar o sistema e com quais permissões?',
  'Como vocês lidam com cancelamentos?',
  'Quais relatórios seriam úteis para a clínica?',
  'Como você avaliaria se o novo sistema deu certo?',
];
const model = createLiveAgentDeepSeekLanguageModel({
  model: 'deepseek-flash',
  apiKey: process.env.DEEPSEEK_API_KEY,
});
const samples = [],
  failures = [];
for (let index = 0; index < 20; index += 1) {
  const context = llm.ChatContext.empty();
  context.addMessage({ role: 'system', content: persona });
  context.addMessage({ role: 'user', content: questions[index % questions.length] });
  const started = performance.now();
  const sample = { index, condition: index === 0 ? 'first-request' : 'warm' };
  const stream = model.chat({
    chatCtx: context,
    connOptions: { timeoutMs: 5_000, maxRetry: 1, retryIntervalMs: 500 },
  });
  try {
    for await (const chunk of stream)
      if (chunk.delta?.content) sample.firstTextMs ??= performance.now() - started;
    sample.totalMs = performance.now() - started;
    if (!sample.firstTextMs) throw new Error('empty text');
    samples.push(sample);
  } catch (error) {
    failures.push({ ...sample, error: error.message });
  } finally {
    stream.close();
  }
  console.log(`completed stock SDK ${index + 1}/20`);
}
await writeFile(
  '/tmp/rehearsal-live-agent-sdk-baseline.json',
  JSON.stringify(
    {
      startedAt,
      finishedAt: new Date().toISOString(),
      node: process.version,
      protocol:
        'Unmodified production DeepSeek LiveKit adapter; default OpenAI fetch transport; serial requests; same persona and five questions as instrumented trials',
      samples,
      failures,
    },
    null,
    2,
  ),
);
