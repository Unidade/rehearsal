import { describe, expect, it } from 'vitest';
import { buildLiveAgentTranscriptCommand } from './live-agent-transcript.ts';

describe('LiveAgent transcript lineage', () => {
  it('keeps a typed turn typed when it travels through the live channel', () => {
    expect(
      buildLiveAgentTranscriptCommand(
        { id: 'sdk-1', role: 'student', content: 'Hello', clientMessageId: 'client-1' },
        false,
      ),
    ).toEqual({
      agentEventId: 'sdk-1',
      role: 'student',
      content: 'Hello',
      clientMessageId: 'client-1',
      modality: 'text',
      purpose: 'turn',
    });
  });
  it('records spoken turns with their stable SDK event identity', () => {
    expect(
      buildLiveAgentTranscriptCommand({ id: 'sdk-2', role: 'student', content: 'Hello' }, false)
        .modality,
    ).toBe('voice');
    expect(
      buildLiveAgentTranscriptCommand({ id: 'sdk-2', role: 'student', content: 'Hello' }, false)
        .agentEventId,
    ).toBe('sdk-2');
  });
  it('marks an explicitly identified opening rather than every first Stakeholder reply', () => {
    const turn = { id: 'sdk-3', role: 'stakeholder' as const, content: 'Hello' };
    expect(buildLiveAgentTranscriptCommand(turn, true).purpose).toBe('opening');
    expect(buildLiveAgentTranscriptCommand(turn, false).purpose).toBe('turn');
  });
});
