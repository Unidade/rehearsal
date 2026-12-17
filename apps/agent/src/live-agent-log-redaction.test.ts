import { describe, expect, it, vi } from 'vitest';
import {
  installLiveAgentLogRedaction,
  redactLiveAgentLogLine,
} from './live-agent-log-redaction.ts';

describe('redactLiveAgentLogLine', () => {
  it('replaces SDK PII values and keeps operational fields and the newline', () => {
    const line = `${JSON.stringify({
      level: 30,
      msg: 'playout completed without interruption',
      speech_id: 'speech_1',
      'lk.pii.message': 'Olá, a clínica abre às oito.',
    })}\n`;

    const redacted = redactLiveAgentLogLine(line);

    expect(redacted.endsWith('\n')).toBe(true);
    expect(JSON.parse(redacted)).toEqual({
      level: 30,
      msg: 'playout completed without interruption',
      speech_id: 'speech_1',
      'lk.pii.message': '[redacted]',
    });
    expect(redacted).not.toContain('clínica');
  });

  it('redacts PII keys nested in objects and arrays', () => {
    const line = JSON.stringify({
      msg: 'fallback',
      attempt: { 'lk.pii.response.text': 'segredo', items: [{ 'lk.pii.call_id': 'call-1' }] },
    });

    expect(JSON.parse(redactLiveAgentLogLine(line))).toEqual({
      msg: 'fallback',
      attempt: {
        'lk.pii.response.text': '[redacted]',
        items: [{ 'lk.pii.call_id': '[redacted]' }],
      },
    });
  });

  it('returns lines without PII unchanged', () => {
    const line = '{"msg":"live agent session metrics","stored":3}\n';
    expect(redactLiveAgentLogLine(line)).toBe(line);
  });

  it('withholds a line it cannot parse rather than leak a PII field', () => {
    const redacted = redactLiveAgentLogLine('{"lk.pii.message":"Olá" broken\n');
    expect(redacted).not.toContain('Olá');
    expect(JSON.parse(redacted)).toEqual({
      msg: 'live agent log line withheld: unparseable PII field',
    });
  });
});

describe('installLiveAgentLogRedaction', () => {
  it('redacts string and buffer writes and forwards the write arguments', () => {
    const written: unknown[][] = [];
    const stream = {
      write: vi.fn((...args: unknown[]) => {
        written.push(args);
        return true;
      }),
    };
    installLiveAgentLogRedaction(stream);
    const done = vi.fn();

    stream.write('{"lk.pii.message":"Olá"}\n', 'utf8', done);
    stream.write(Buffer.from('{"lk.pii.message":"Tchau"}\n'));
    stream.write('plain\n');

    expect(written[0]).toEqual(['{"lk.pii.message":"[redacted]"}\n', 'utf8', done]);
    expect(String(written[1]?.[0])).toBe('{"lk.pii.message":"[redacted]"}\n');
    expect(written[2]).toEqual(['plain\n']);
  });
});
