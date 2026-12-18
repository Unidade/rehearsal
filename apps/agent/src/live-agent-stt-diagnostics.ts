import { AsyncLocalStorage } from 'node:async_hooks';
import { channel } from 'node:diagnostics_channel';
import type { ClientRequest } from 'node:http';
import type { Socket } from 'node:net';

// Flux creates its socket and schedules SDK retries inside SpeechStream's
// asynchronous task. Keep that context across retries, separate from other jobs.
type Stream = {
  request(request: ClientRequest): void;
  warning(line: string): void;
};
const currentStream = new AsyncLocalStorage<Stream>();
const heartbeat = 'Deepgram did not answer a ping in time, terminating the socket';
const retry = 'failed to recognize speech; retrying';

export function installSttRequestObserver() {
  const requests = channel('http.client.request.created');
  function observe(message: unknown) {
    const stream = currentStream.getStore();
    if (!stream) return;
    const { request } = message as { request: ClientRequest };
    if (
      request.getHeader('upgrade') === 'websocket' &&
      request.path.split('?')[0] === '/v2/listen'
    ) {
      stream.request(request);
    }
  }
  requests.subscribe(observe);
  return () => requests.unsubscribe(observe);
}

// The SDK intentionally omits recoverable retries from STT error events.
// Accept only the two known JSON warnings, never forward their payloads.
export function observeSttLogLine(line: string) {
  if (line.includes(heartbeat) || line.includes(retry)) currentStream.getStore()?.warning(line);
}

// Read counters from the transport. No data listeners, payload inspection,
// extra pings or changes to the plugin's connection policy.
function observeSocket(
  request: ClientRequest,
  id: number,
  timers: Set<NodeJS.Timeout>,
  report: (stage: string, fields: Record<string, unknown>) => void,
  onUpgrade: () => void,
) {
  const start = performance.now();
  let socket: Socket | null = null;
  let read = 0;
  let written = 0;
  let lastRead = start;
  let lastWrite = start;
  let lastTick = start;
  let peakDelayMs = 0;
  let upgraded = false;
  let closed = false;
  let transportError: string | undefined;
  const handshake: { lookupMs?: number; tcpMs?: number; tlsMs?: number } = {};
  const elapsed = () => Math.round(performance.now() - start);
  function recordError(error: NodeJS.ErrnoException) {
    const code = error.code;
    transportError =
      code &&
      [
        'EAI_AGAIN',
        'ENOTFOUND',
        'ECONNREFUSED',
        'ECONNRESET',
        'ETIMEDOUT',
        'EPIPE',
        'ENETUNREACH',
        'EHOSTUNREACH',
        'ERR_TLS_CERT_ALTNAME_INVALID',
        'CERT_HAS_EXPIRED',
      ].includes(code)
        ? code
        : 'other';
  }
  function sample() {
    const now = performance.now();
    if (!closed) peakDelayMs = Math.max(peakDelayMs, Math.round(now - lastTick - 1000));
    lastTick = now;
    if (socket && socket.bytesRead !== read) {
      read = socket.bytesRead;
      lastRead = now;
    }
    if (socket && socket.bytesWritten !== written) {
      written = socket.bytesWritten;
      lastWrite = now;
    }
    return {
      connection: id,
      upgraded,
      closed,
      transportError,
      ...handshake,
      ageMs: Math.round(now - start),
      peakDelayMs,
      bytesRead: read,
      bytesWritten: written,
      sinceReadMs: read ? Math.round(now - lastRead) : null,
      sinceWriteMs: written ? Math.round(now - lastWrite) : null,
      bufferedBytes: socket?.writableLength ?? 0,
    };
  }
  const timer = setInterval(sample, 1000).unref();
  timers.add(timer);
  function finish() {
    closed = true;
    clearInterval(timer);
    timers.delete(timer);
    report('stt_socket_closed', sample());
  }
  request.once('error', recordError);
  request.once('socket', (value) => {
    value.once('lookup', () => {
      handshake.lookupMs = elapsed();
    });
    value.once('connect', () => {
      handshake.tcpMs = elapsed();
    });
    value.once('secureConnect', () => {
      handshake.tlsMs = elapsed();
    });
    value.once('error', recordError);
    socket = value;
    value.once('close', finish);
  });
  request.once('close', () => {
    if (!socket) finish();
  });
  request.once('upgrade', (response) => {
    upgraded = true;
    onUpgrade();
    const providerId = response.headers['dg-request-id'];
    report('stt_socket_open', {
      ...sample(),
      ...(typeof providerId === 'string' &&
      /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(providerId)
        ? { providerRequestId: providerId }
        : {}),
    });
  });
  request.once('response', (response) => {
    report('stt_upgrade_rejected', { ...sample(), status: response.statusCode });
  });
  return sample;
}

export function createSttDiagnostics(
  liveSessionId: string,
  emit: (record: Record<string, unknown>) => void = (record) =>
    console.info(JSON.stringify(record)),
) {
  const started = performance.now();
  let stopped = false;
  let latestSocket: (() => object) | undefined;
  let lastFinal: number | undefined;
  let pendingSince: number | undefined;
  const timers = new Set<NodeJS.Timeout>();
  const counts = {
    connections: 0,
    upgrades: 0,
    heartbeatTimeouts: 0,
    retries: 0,
    finalTranscripts: 0,
    transcriptionTimeouts: 0,
    resumedAfterRetry: 0,
  };

  function report(stage: string, fields: Record<string, unknown> = {}) {
    if (stopped) return;
    const now = performance.now();
    emit({
      event: 'live_agent',
      stage,
      liveSessionId,
      elapsedMs: Math.round(now - started),
      sinceFinalMs: lastFinal === undefined ? null : Math.round(now - lastFinal),
      ...fields,
    });
  }

  function openStream<T>(create: () => T) {
    let connection = 0;
    let snapshot = () => ({ connection });
    return currentStream.run(
      {
        request(request) {
          if (stopped) return;
          const id = ++counts.connections;
          connection = id;
          snapshot = observeSocket(request, id, timers, report, () => {
            if (!stopped) counts.upgrades++;
          });
          latestSocket = snapshot;
          report('stt_connecting', { connection: id });
        },
        warning(line) {
          if (stopped) return;
          let entry;
          try {
            entry = JSON.parse(line);
          } catch {
            return;
          }
          if (entry?.level !== 40) return;
          if (entry.msg === heartbeat) {
            counts.heartbeatTimeouts++;
            report('stt_heartbeat_timeout', snapshot());
          } else if (entry.msg === retry && entry.stt === 'deepgram.STTv2') {
            counts.retries++;
            pendingSince ??= performance.now();
            report('stt_retry', {
              ...snapshot(),
              attempt: Number.isSafeInteger(entry.attempt) ? entry.attempt : null,
              retryIntervalMs: Number.isSafeInteger(entry.retryIntervalMs)
                ? entry.retryIntervalMs
                : null,
            });
          }
        },
      },
      create,
    );
  }

  return {
    openStream,
    finalTranscript() {
      if (stopped) return;
      counts.finalTranscripts++;
      if (pendingSince !== undefined) {
        counts.resumedAfterRetry++;
        report('stt_final_after_retry', {
          retryToFinalMs: Math.round(performance.now() - pendingSince),
        });
        pendingSince = undefined;
      }
      lastFinal = performance.now();
    },
    transcriptionTimeout(speechDurationMs: number) {
      if (stopped) return;
      counts.transcriptionTimeouts++;
      report('stt_transcription_timeout', { ...latestSocket?.(), speechDurationMs });
    },
    stop() {
      stopped = true;
      for (const timer of timers) clearInterval(timer);
      timers.clear();
      return {
        ...counts,
        awaitingFinalAfterRetry: pendingSince !== undefined,
        latestSocket: latestSocket?.() ?? null,
      };
    },
  };
}
