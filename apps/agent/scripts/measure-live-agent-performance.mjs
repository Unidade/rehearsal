import { createRequire } from 'node:module';
import { Agent, request } from 'node:https';
import { request as requestHttp } from 'node:http';
import { Readable } from 'node:stream';
import { performance, monitorEventLoopDelay } from 'node:perf_hooks';
import { writeFile } from 'node:fs/promises';
import { initializeLogger, llm } from '@livekit/agents';
import * as fishaudio from '@livekit/agents-plugin-fishaudio';
import { buildStakeholderPersona } from '@rehearsal/shared';
import { createLiveAgentDeepSeekLanguageModel } from '../src/live-agent-language-model.ts';

// Resolve the same transport dependencies as the installed plugins.
const openaiRequire = createRequire(import.meta.resolve('@livekit/agents-plugin-openai'));
const fishRequire = createRequire(import.meta.resolve('@livekit/agents-plugin-fishaudio'));
const { OpenAI } = openaiRequire('openai');
const { WebSocket } = fishRequire('ws');
const { decode } = fishRequire('@msgpack/msgpack');
initializeLogger({ pretty: false, level: 'error' });
const samples = [];
const failures = [];
const eventLoop = monitorEventLoopDelay({ resolution: 10 });
eventLoop.enable();
const startedAt = new Date().toISOString();
const now = () => performance.now();
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function measureRequest(url, options, timing) {
  const started = now();
  return new Promise((resolve, reject) => {
    const req = (url.startsWith('https:') ? request : requestHttp)(url, options, (res) => {
      timing.headersMs = now() - started;
      timing.status = res.statusCode;
      resolve(res);
    });
    req.on('socket', (socket) => {
      timing.reused = req.reusedSocket;
      if (socket.connecting) {
        socket.once('lookup', () => {
          timing.dnsMs = now() - started;
        });
        socket.once('connect', () => {
          timing.tcpReadyMs = now() - started;
        });
        socket.once('secureConnect', () => {
          timing.tlsReadyMs = now() - started;
        });
      }
    });
    req.once('finish', () => {
      timing.requestSentMs = now() - started;
    });
    req.setTimeout(30_000, () => req.destroy(new Error('transport timeout')));
    req.on('error', reject);
    req.end(options.body);
  });
}

async function networkProbe(name, url, count = 20) {
  const agent = url.startsWith('https:') ? new Agent({ keepAlive: true }) : undefined;
  for (let index = 0; index < count; index += 1) {
    const timing = { stage: name, condition: index % 2 ? 'warm' : 'cold', index };
    try {
      const res = await measureRequest(
        url,
        { method: 'HEAD', agent: index % 2 ? agent : false },
        timing,
      );
      timing.condition = timing.reused ? 'warm' : 'cold';
      for await (const _chunk of res) {
        /* Drain to permit reuse. */
      }
      timing.afterSendToHeadersMs = timing.headersMs - timing.requestSentMs;
      samples.push(timing);
    } catch (error) {
      failures.push({ ...timing, error: error.message });
    }
  }
  agent?.destroy();
  console.log(`completed network: ${name}`);
}

const questions = [
  'Qual é o maior problema no agendamento hoje?',
  'Quem precisa usar o sistema e com quais permissões?',
  'Como vocês lidam com cancelamentos?',
  'Quais relatórios seriam úteis para a clínica?',
  'Como você avaliaria se o novo sistema deu certo?',
];
const persona = buildStakeholderPersona({
  name: 'Marcos',
  description: 'Gerente de uma clínica pequena.',
  systemPrompt:
    'Você coordena o agendamento de consultas por telefone e planilhas. Descreva problemas concretos quando perguntado, sem inventar requisitos técnicos.',
}, 'pt-BR');
const model = 'deepseek-flash';
const transportAgent = new Agent({ keepAlive: true });
let activeLlm;
const client = new OpenAI({
  apiKey: process.env.DEEPSEEK_API_KEY,
  baseURL: 'https://api.deepseek.com',
  maxRetries: 0,
  fetch: async (url, init) => {
    const timing = { startedMs: now() - activeLlm.started };
    activeLlm.requests.push(timing);
    const headers = Object.fromEntries(new Headers(init.headers));
    const res = await measureRequest(
      String(url),
      {
        method: init.method,
        headers,
        body: init.body,
        agent: activeLlm.condition === 'cold' ? false : transportAgent,
        signal: init.signal,
      },
      timing,
    );
    let pending = '';
    res.on('data', (chunk) => {
      pending += chunk.toString();
      let newline;
      while ((newline = pending.indexOf('\n')) >= 0) {
        const line = pending.slice(0, newline);
        pending = pending.slice(newline + 1);
        if (!line.startsWith('data: ') || line.includes('[DONE]')) continue;
        try {
          const event = JSON.parse(line.slice(6));
          if (event.choices?.some((choice) => choice.delta?.content)) {
            activeLlm.rawFirstTextMs ??= now() - activeLlm.started;
            activeLlm.rawLastTextMs = now() - activeLlm.started;
          }
          if (event.usage) activeLlm.usage = event.usage;
        } catch {
          /* Ignore incomplete/non-JSON keepalives. */
        }
      }
    });
    return new Response(Readable.toWeb(res), { status: res.statusCode, headers: res.headers });
  },
});
const languageModel = createLiveAgentDeepSeekLanguageModel({
  model,
  apiKey: process.env.DEEPSEEK_API_KEY,
  client,
});

// Observe Fish's actual SDK websocket without replacing its pooling/retry behavior.
let activeTts;
const originalEmit = WebSocket.prototype.emit;
const originalSend = WebSocket.prototype.send;
WebSocket.prototype.emit = function (event, ...args) {
  if (activeTts && this.url?.includes('api.fish.audio')) {
    if (event === 'open') activeTts.connections.push(now() - activeTts.started);
    if (event === 'message') {
      try {
        const message = decode(args[0]);
        if (message.event === 'audio' && message.audio?.length)
          activeTts.rawFirstAudioMs ??= now() - activeTts.started;
      } catch {
        /* Transport/plugin owns invalid-frame handling. */
      }
    }
  }
  return originalEmit.call(this, event, ...args);
};
WebSocket.prototype.send = function (data, ...args) {
  if (activeTts && this.url?.includes('api.fish.audio')) {
    try {
      if (decode(data).event === 'text') activeTts.textSentMs ??= now() - activeTts.started;
    } catch {
      /* Non-messagepack frame. */
    }
  }
  return originalSend.call(this, data, ...args);
};
let speechProvider = new fishaudio.TTS({
  model: 's2.1-pro-free',
  voiceId: '7f9e39457c094a1888826499ec7daa29',
});

try {
  // Independent hosts sampled serially: no benchmark-created concurrency/load.
  for (const [name, url] of [
    ['deepseek-edge', 'https://api.deepseek.com/models'],
    ['fish-edge', 'https://api.fish.audio/'],
    ['deepgram-edge', 'https://api.deepgram.com/'],
    ['fastify-local', `${process.env.REHEARSAL_API_URL}/api/health`],
    ['livekit-local', process.env.LIVEKIT_URL.replace('ws:', 'http:').replace('wss:', 'https:')],
  ])
    await networkProbe(name, url);
  for (let index = 0; index < 40; index += 1) {
    const condition = index < 30 ? (index % 3 === 0 ? 'cold' : 'warm') : 'idle-15s';
    if (condition === 'idle-15s') await pause(15_000);
    const chatCtx = llm.ChatContext.empty();
    chatCtx.addMessage({ role: 'system', content: persona });
    chatCtx.addMessage({ role: 'user', content: questions[index % questions.length] });
    activeLlm = { stage: 'llm', condition, index, started: now(), requests: [], model };
    let text = '';
    const stream = languageModel.chat({
      chatCtx,
      connOptions: { timeoutMs: 5_000, maxRetry: 1, retryIntervalMs: 500 },
    });
    try {
      for await (const chunk of stream) {
        if (chunk.delta?.content) {
          activeLlm.sdkFirstTextMs ??= now() - activeLlm.started;
          text += chunk.delta.content;
        }
      }
      activeLlm.totalMs = now() - activeLlm.started;
      activeLlm.decodeDeliveryMs = activeLlm.sdkFirstTextMs - activeLlm.rawFirstTextMs;
      activeLlm.streamTextMs = activeLlm.rawLastTextMs - activeLlm.rawFirstTextMs;
      if (!text) throw new Error('empty model text');
      samples.push(activeLlm);
    } catch (error) {
      failures.push({ ...activeLlm, error: error.message });
    } finally {
      stream.close();
    }
    const llmTiming = activeLlm;
    activeLlm = undefined;
    if (condition === 'cold') {
      await speechProvider.close();
      speechProvider = new fishaudio.TTS({
        model: 's2.1-pro-free',
        voiceId: '7f9e39457c094a1888826499ec7daa29',
      });
    }
    activeTts = {
      stage: 'tts',
      condition,
      index,
      started: now(),
      connections: [],
      characters: text.length,
    };
    const synthesis = speechProvider.stream({
      connOptions: { timeoutMs: 10_000, maxRetry: 3, retryIntervalMs: 2_000 },
    });
    try {
      synthesis.pushText(text || 'A clínica precisa melhorar o agendamento das consultas.');
      synthesis.endInput();
      let audioMs = 0;
      for await (const chunk of synthesis) {
        if (!chunk.frame) continue;
        activeTts.sdkFirstAudioMs ??= now() - activeTts.started;
        audioMs += (chunk.frame.samplesPerChannel / chunk.frame.sampleRate) * 1000;
      }
      activeTts.totalMs = now() - activeTts.started;
      activeTts.audioDurationMs = audioMs;
      activeTts.afterTextToAudioMs = activeTts.rawFirstAudioMs - activeTts.textSentMs;
      activeTts.decodeDeliveryMs = activeTts.sdkFirstAudioMs - activeTts.rawFirstAudioMs;
      activeTts.sequentialTextToAudioMs = llmTiming.totalMs + activeTts.sdkFirstAudioMs;
      if (!audioMs) throw new Error('empty synthesis');
      samples.push(activeTts);
    } catch (error) {
      failures.push({ ...activeTts, error: error.message });
    } finally {
      synthesis.close();
      activeTts = undefined;
    }
    console.log(`completed turn ${index + 1}/40 (${condition})`);
  }
} finally {
  await speechProvider.close();
  transportAgent.destroy();
  WebSocket.prototype.emit = originalEmit;
  WebSocket.prototype.send = originalSend;
  eventLoop.disable();
  const summaries = {};
  for (const sample of samples) {
    const key = `${sample.stage}/${sample.condition}`;
    summaries[key] ??= {};
    for (const [field, value] of Object.entries(sample)) {
      if (!Number.isFinite(value) || !field.endsWith('Ms') || field === 'started') continue;
      (summaries[key][field] ??= []).push(value);
    }
  }
  for (const group of Object.values(summaries))
    for (const [field, values] of Object.entries(group)) {
      values.sort((a, b) => a - b);
      const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
      const sd =
        values.length > 1
          ? Math.sqrt(
              values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (values.length - 1),
            )
          : 0;
      group[field] = {
        n: values.length,
        mean,
        sd,
        median: values[Math.floor(values.length / 2)],
        p95: values[Math.ceil(values.length * 0.95) - 1],
        min: values[0],
        max: values.at(-1),
      };
    }
  const output = process.argv[2] ?? '/tmp/rehearsal-live-agent-performance.json';
  await writeFile(
    output,
    JSON.stringify(
      {
        startedAt,
        finishedAt: new Date().toISOString(),
        node: process.version,
        protocol:
          'HTTPS/1.1 instrumented SDK transport; serial trials; 10 cold, 20 warm, 10 idle turns; HEAD edge probes include edge service time; no one-way or pure inference claim; LLM then TTS serial, not AgentSession overlapped playback',
        eventLoop: {
          meanMs: eventLoop.mean / 1e6,
          p99Ms: eventLoop.percentile(99) / 1e6,
          maxMs: eventLoop.max / 1e6,
        },
        summaries,
        failures,
        samples,
      },
      null,
      2,
    ),
  );
  console.log(`saved ${output}; failures=${failures.length}`);
}
