import { channel } from 'node:diagnostics_channel';
import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import {
  createSttDiagnostics,
  installSttRequestObserver,
  observeSttLogLine,
} from './live-agent-stt-diagnostics.ts';

const retry = JSON.stringify({
  level: 40,
  msg: 'failed to recognize speech; retrying',
  stt: 'deepgram.STTv2',
  attempt: 1,
  retryIntervalMs: 100,
  error: { message: 'secret' },
  'lk.pii.text': 'private',
});
const heartbeat = JSON.stringify({
  level: 40,
  msg: 'Deepgram did not answer a ping in time, terminating the socket',
});

describe('Agent STT transport diagnostics', () => {
  it('keeps concurrent streams isolated and reports a final only once per retry episode', async () => {
    const records: Record<string, unknown>[] = [];
    const first = createSttDiagnostics('one', (record) => records.push(record));
    const second = createSttDiagnostics('two', (record) => records.push(record));
    await Promise.all([
      first.openStream(async () => {
        await Promise.resolve();
        observeSttLogLine(heartbeat);
        observeSttLogLine(retry);
        observeSttLogLine(retry);
      }),
      second.openStream(async () => {
        await Promise.resolve();
        observeSttLogLine(retry);
      }),
    ]);
    first.finalTranscript();
    first.finalTranscript();
    expect(first.stop()).toMatchObject({
      heartbeatTimeouts: 1,
      retries: 2,
      finalTranscripts: 2,
      resumedAfterRetry: 1,
      awaitingFinalAfterRetry: false,
    });
    expect(second.stop()).toMatchObject({
      heartbeatTimeouts: 0,
      retries: 1,
      resumedAfterRetry: 0,
      awaitingFinalAfterRetry: true,
    });
    expect(records.filter((r) => r.liveSessionId === 'two')).toEqual([
      expect.objectContaining({ stage: 'stt_retry', attempt: 1, retryIntervalMs: 100 }),
    ]);
    expect(JSON.stringify(records)).not.toMatch(/secret|private|lk\.pii|error/);
  });

  it('ignores malformed, unrelated, unscoped and late warnings', () => {
    const emit = vi.fn();
    const diagnostics = createSttDiagnostics('attempt', emit);
    observeSttLogLine(retry);
    diagnostics.openStream(() => {
      observeSttLogLine(heartbeat.slice(0, -1));
      observeSttLogLine(retry.replace('deepgram.STTv2', 'elsewhere'));
      observeSttLogLine(retry.replace('40', '30'));
      observeSttLogLine(JSON.stringify({ level: 40, msg: 'other', text: heartbeat }));
      diagnostics.stop();
      observeSttLogLine(heartbeat);
      diagnostics.transcriptionTimeout(900);
    });
    expect(emit).not.toHaveBeenCalled();
  });

  it('distinguishes speech with no final from a confirmed transport failure', () => {
    const emit = vi.fn();
    const diagnostics = createSttDiagnostics('attempt', emit);
    diagnostics.transcriptionTimeout(750);
    expect(emit).toHaveBeenCalledWith(
      expect.objectContaining({
        liveSessionId: 'attempt',
        stage: 'stt_transcription_timeout',
        speechDurationMs: 750,
        sinceFinalMs: null,
      }),
    );
    expect(diagnostics.stop()).toMatchObject({
      transcriptionTimeouts: 1,
      heartbeatTimeouts: 0,
      retries: 0,
    });
  });
});

it('samples socket activity without reading audio, URLs or untrusted error details into logs', () => {
  vi.useFakeTimers();
  const remove = installSttRequestObserver();
  const records: Record<string, unknown>[] = [];
  const diagnostics = createSttDiagnostics('session', (record) => records.push(record));
  const socket = Object.assign(new EventEmitter(), { bytesRead: 123, bytesWritten: 1000 });
  const request = Object.assign(new EventEmitter(), {
    path: '/v2/listen?keyterm=secret',
    getHeader: () => 'websocket',
  });
  try {
    const publish = () => channel('http.client.request.created').publish({ request });
    publish();
    diagnostics.openStream(() => {
      publish();
      request.emit('socket', socket);
      request.emit('upgrade', { headers: { 'dg-request-id': 'secret' } });
      expect(socket.listenerCount('data')).toBe(0);
      vi.advanceTimersByTime(4500);
      socket.bytesWritten += 12000;
      diagnostics.transcriptionTimeout(1300);
      socket.emit('error', { code: 'secret', message: 'secret' });
      socket.emit('close');
    });
    expect(records.map((r) => r.stage)).toEqual([
      'stt_connecting',
      'stt_socket_open',
      'stt_transcription_timeout',
      'stt_socket_closed',
    ]);
    expect(records[2]).toMatchObject({
      sinceReadMs: 4500,
      sinceWriteMs: 0,
      bytesWritten: 13000,
      upgraded: true,
    });
    expect(records[3]).toMatchObject({ transportError: 'other', closed: true });
    expect(JSON.stringify(records)).not.toContain('secret');
    expect(vi.getTimerCount()).toBe(0);
    expect(diagnostics.stop().latestSocket).toMatchObject({
      connection: 1,
      closed: true,
      bytesWritten: 13000,
    });
  } finally {
    diagnostics.stop();
    remove();
    vi.useRealTimers();
  }
});
