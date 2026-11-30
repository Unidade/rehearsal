import { randomUUID } from 'node:crypto';
import { REHEARSAL_TYPED_MESSAGE_CLIENT_ID_ATTRIBUTE } from '@rehearsal/shared';
import { describe, expect, it, vi } from 'vitest';
import {
  answerLiveAgentTypedInput,
  createLiveAgentTypedInputMessage,
  readLiveAgentTypedMessageClientId,
} from './live-agent-typed-input.ts';

describe('live Agent typed input', () => {
  it('keeps the browser client id on the Student conversation item', () => {
    const clientMessageId = randomUUID();
    const item = createLiveAgentTypedInputMessage('Qual é o prazo?', {
      [REHEARSAL_TYPED_MESSAGE_CLIENT_ID_ATTRIBUTE]: clientMessageId,
    });
    expect(item.role).toBe('user');
    expect(item.textContent).toBe('Qual é o prazo?');
    expect(readLiveAgentTypedMessageClientId(item)).toBe(clientMessageId);
  });

  it.each([undefined, {}, { [REHEARSAL_TYPED_MESSAGE_CLIENT_ID_ATTRIBUTE]: 'not-a-uuid' }])(
    'answers a turn without a valid client id and stores none (%o)',
    (attributes) => {
      const item = createLiveAgentTypedInputMessage('Olá', attributes);
      expect(readLiveAgentTypedMessageClientId(item)).toBeUndefined();
    },
  );

  it('interrupts and replies to the item it built', () => {
    const clientMessageId = randomUUID();
    const session = { interrupt: vi.fn(), generateReply: vi.fn() };
    answerLiveAgentTypedInput(session as never, {
      text: 'Pode repetir?',
      info: {
        id: 'stream-1',
        topic: 'lk.chat',
        timestamp: 0,
        mimeType: 'text/plain',
        attributes: { [REHEARSAL_TYPED_MESSAGE_CLIENT_ID_ATTRIBUTE]: clientMessageId },
      } as never,
    });
    expect(session.interrupt).toHaveBeenCalledOnce();
    const userInput = session.generateReply.mock.calls[0]?.[0]?.userInput;
    expect(readLiveAgentTypedMessageClientId(userInput)).toBe(clientMessageId);
  });
});
