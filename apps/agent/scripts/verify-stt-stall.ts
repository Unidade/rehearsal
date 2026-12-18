// Exercise the installed Flux plugin, including its real ping deadline and SDK retry.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { initializeLogger, stt } from '@livekit/agents';
import { AudioFrame } from '@livekit/rtc-node';
import { WebSocketServer } from 'ws';
import { installLiveAgentLogRedaction } from '../src/live-agent-log-redaction.ts';
import { ObservedFlux } from '../src/live-agent-speech-pipeline.ts';
import {
  createSttDiagnostics,
  installSttRequestObserver,
  observeSttLogLine,
} from '../src/live-agent-stt-diagnostics.ts';

installLiveAgentLogRedaction(process.stdout, observeSttLogLine);
initializeLogger({ pretty: false, level: 'warn' });
const uninstall = installSttRequestObserver();
const server = new WebSocketServer({ host: '127.0.0.1', port: 0, autoPong: false });
await once(server, 'listening');
const address = server.address();
assert.ok(address && typeof address !== 'string');
let connections = 0;
let pings = 0;
server.on('connection', (socket) => {
  connections++;
  socket.on('ping', () => {
    pings++;
  });
  if (connections === 1) return;
  socket.once('message', () => {
    for (const event of ['StartOfTurn', 'EndOfTurn']) {
      socket.send(
        JSON.stringify({
          type: 'TurnInfo',
          event,
          transcript: 'teste',
          words: [{ confidence: 1 }],
        }),
      );
    }
  });
});
const records: Record<string, unknown>[] = [];
const diagnostics = createSttDiagnostics('loopback', (record) => {
  records.push(record);
  console.info(JSON.stringify(record));
});
const flux = new ObservedFlux({
  apiKey: 'loopback-only',
  endpointUrl: `ws://127.0.0.1:${address.port}/v2/listen`,
});
flux.diagnostics = diagnostics;
const stream = flux.stream();
const input = setInterval(
  () => stream.pushFrame(new AudioFrame(new Int16Array(800), 16000, 1, 800)),
  50,
);
const timeout = setTimeout(() => stream.close(), 60000);
try {
  for await (const event of stream) {
    if (event.type === stt.SpeechEventType.FINAL_TRANSCRIPT) {
      diagnostics.finalTranscript();
      break;
    }
  }
  const summary = diagnostics.stop();
  console.info(JSON.stringify(summary));
  assert.equal(pings, 1);
  assert.equal(connections, 2);
  assert.equal(summary.upgrades, 2);
  assert.equal(summary.heartbeatTimeouts, 1);
  assert.equal(summary.retries, 1);
  assert.equal(summary.resumedAfterRetry, 1);
  const stall = records.find((record) => record.stage === 'stt_heartbeat_timeout');
  assert.ok(stall && Number(stall.bytesWritten) > 100000 && Number(stall.sinceReadMs) > 30000);
} finally {
  clearInterval(input);
  clearTimeout(timeout);
  diagnostics.stop();
  stream.close();
  for (const socket of server.clients) socket.terminate();
  server.close();
  uninstall();
}
