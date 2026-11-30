import { createRequire } from 'node:module';
import { performance } from 'node:perf_hooks';
import { writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { initializeLogger, stt } from '@livekit/agents';
import { STTv2 } from '@livekit/agents-plugin-deepgram';
import { AudioFrame, Room, dispose } from '@livekit/rtc-node';
import { AccessToken } from 'livekit-server-sdk';

initializeLogger({ pretty: false, level: 'error' });
const samples = [],
  failures = [];
const now = () => performance.now();
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const startedAt = new Date().toISOString();
const requireDeepgram = createRequire(import.meta.resolve('@livekit/agents-plugin-deepgram'));
const { WebSocket } = requireDeepgram('ws');
const originalEmit = WebSocket.prototype.emit;
const originalSend = WebSocket.prototype.send;
let active;
WebSocket.prototype.emit = function (event, ...args) {
  if (active && this.url?.includes('deepgram.com')) {
    if (event === 'open') {
      active.openMs = now() - active.started;
      active.openResolve?.();
    }
    if (event === 'message') {
      try {
        const message = JSON.parse(args[0].toString());
        if (message.event === 'EndOfTurn') active.rawEndOfTurnMs = now() - active.started;
      } catch {
        /* Plugin owns parsing failures. */
      }
    }
  }
  return originalEmit.call(this, event, ...args);
};
WebSocket.prototype.send = function (data, ...args) {
  if (active && this.url?.includes('deepgram.com') && data instanceof Int16Array)
    active.lastWireAudioMs = now() - active.started;
  return originalSend.call(this, data, ...args);
};
let rooms = [new Room(), new Room()];
const roomName = `rehearsal-perf-${randomUUID()}`;
const topic = 'rehearsal.performance.echo';
try {
  for (let trial = 0; trial < 10; trial += 1) {
    for (let index = 0; index < 2; index += 1) {
      const token = new AccessToken(process.env.LIVEKIT_API_KEY, process.env.LIVEKIT_API_SECRET, {
        identity: `perf-${index}`,
        ttl: '10m',
      });
      token.addGrant({
        roomJoin: true,
        room: `${roomName}-${trial}`,
        canPublishData: true,
        canSubscribe: true,
      });
      const started = now();
      await rooms[index].connect(process.env.LIVEKIT_URL, await token.toJwt());
      samples.push({ stage: 'livekit-join', index, trial, totalMs: now() - started });
    }
    if (trial < 9) {
      await Promise.all(rooms.map((room) => room.disconnect()));
      rooms = [new Room(), new Room()];
    }
  }
  let receive;
  rooms[1].registerTextStreamHandler(topic, async (reader) => {
    await rooms[1].localParticipant.sendText(await reader.readAll(), {
      topic,
      destinationIdentities: ['perf-0'],
    });
  });
  rooms[0].registerTextStreamHandler(topic, async (reader) => {
    await reader.readAll();
    receive?.();
  });
  await pause(1_000);
  for (let index = 0; index < 30; index += 1) {
    const started = now();
    let timer;
    const received = new Promise((resolve, reject) => {
      receive = resolve;
      timer = setTimeout(() => reject(new Error('echo timeout')), 5_000);
    });
    try {
      await rooms[0].localParticipant.sendText(
        `Qual é o maior problema no agendamento hoje? ${index}`,
        { topic, destinationIdentities: ['perf-1'] },
      );
      await received;
      samples.push({ stage: 'livekit-text-roundtrip', index, totalMs: now() - started });
    } catch (error) {
      failures.push({ stage: 'livekit-text-roundtrip', index, error: error.message });
    } finally {
      clearTimeout(timer);
      receive = undefined;
    }
    await pause(100);
  }
  await Promise.all(rooms.map((room) => room.disconnect()));
  // First complete greeting phrase, cut inside an observed pause (1.577–1.813s).
  // Frame pacing follows wall clock, then silence is sent on the same live connection.
  const pcm = execFileSync('ffmpeg', [
    '-hide_banner',
    '-loglevel',
    'error',
    '-i',
    fileURLToPath(
      new URL('../../web/scripts/fixtures/avatar-lipsync-fish-pt-br.mp3', import.meta.url),
    ),
    '-t',
    '1.7',
    '-ar',
    '16000',
    '-ac',
    '1',
    '-f',
    's16le',
    'pipe:1',
  ]);
  const provider = new STTv2({
    model: 'flux-general-multi',
    language: 'pt-BR',
    languageHint: ['pt'],
  });
  for (let index = 0; index < 10; index += 1) {
    active = { stage: 'deepgram-stream', index, started: now() };
    const opened = new Promise((resolve) => {
      active.openResolve = resolve;
    });
    const stream = provider.stream({
      connOptions: { timeoutMs: 10_000, maxRetry: 3, retryIntervalMs: 2_000 },
    });
    const events = [];
    const read = (async () => {
      for await (const event of stream) {
        events.push({
          type: event.type,
          atMs: now() - active.started,
          text: event.alternatives?.[0]?.text,
        });
      }
    })();
    let timer;
    try {
      await Promise.race([
        opened,
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('STT open timeout')), 12_000);
        }),
      ]);
      clearTimeout(timer);
      const speechStart = now();
      const frameSamples = 320;
      const frameCount = Math.ceil(pcm.length / (frameSamples * 2));
      for (let frameIndex = 0; frameIndex < frameCount + 150; frameIndex += 1) {
        await pause(Math.max(0, speechStart + frameIndex * 20 - now()));
        const frame = AudioFrame.create(16_000, 1, frameSamples);
        if (frameIndex < frameCount) {
          const bytes = pcm.subarray(frameIndex * 640, (frameIndex + 1) * 640);
          for (let sample = 0; sample < bytes.length / 2; sample += 1)
            frame.data[sample] = bytes.readInt16LE(sample * 2);
          active.lastInputSpeechMs = now() - active.started;
        }
        stream.pushFrame(frame);
      }
      stream.endInput();
      await Promise.race([
        read,
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('STT shutdown timeout')), 5_000);
        }),
      ]);
      const final = events.findLast((event) => event.type === stt.SpeechEventType.FINAL_TRANSCRIPT);
      const ended = events.findLast((event) => event.type === stt.SpeechEventType.END_OF_SPEECH);
      if (!final || !ended) throw new Error('missing final transcript/end of speech');
      active.finalAfterLastSpeechFrameMs = final.atMs - active.lastInputSpeechMs;
      active.endAfterLastSpeechFrameMs = ended.atMs - active.lastInputSpeechMs;
      active.sdkEndDeliveryMs = ended.atMs - active.rawEndOfTurnMs;
      active.events = events;
      delete active.openResolve;
      samples.push(active);
    } catch (error) {
      delete active.openResolve;
      failures.push({ ...active, error: error.message });
    } finally {
      clearTimeout(timer);
      stream.close();
      await read.catch(() => {});
    }
    console.log(`completed STT ${index + 1}/10`);
  }
  await provider.close();
} catch (error) {
  failures.push({ stage: 'hops', error: error.message });
} finally {
  WebSocket.prototype.emit = originalEmit;
  WebSocket.prototype.send = originalSend;
  await Promise.all(rooms.map((room) => room.disconnect()));
  await dispose();
  await writeFile(
    '/tmp/rehearsal-live-agent-hops.json',
    JSON.stringify(
      {
        startedAt,
        finishedAt: new Date().toISOString(),
        node: process.version,
        samples,
        failures,
        speechFixture:
          'avatar-lipsync-fish-pt-br.mp3 first 1.7 seconds, PCM16 16kHz, 20ms frames; trailing silence 3 seconds; last input frame includes approximately 123ms silence',
      },
      null,
      2,
    ),
  );
  console.log(`saved hops; failures=${failures.length}`);
}
