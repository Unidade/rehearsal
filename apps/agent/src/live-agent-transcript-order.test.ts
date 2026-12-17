import { describe, expect, it } from 'vitest';
import { createLiveAgentTranscriptTurnOrder } from './live-agent-transcript-order.ts';

type TestTurn = { id: string; createdAt: number };

function createRecordedOrder() {
  const persisted: string[] = [];
  const order = createLiveAgentTranscriptTurnOrder<TestTurn>((turn) => persisted.push(turn.id));
  return { order, persisted };
}

describe('LiveAgent transcript turn order', () => {
  it('persists a turn at once while the Stakeholder is silent', () => {
    const { order, persisted } = createRecordedOrder();
    order.recordConversationTurn({ id: 'question', createdAt: 1 });
    expect(persisted).toEqual(['question']);
  });

  it('stores a reply before a question typed while that reply was being spoken', () => {
    const { order, persisted } = createRecordedOrder();
    order.recordConversationTurn({ id: 'question-1', createdAt: 100 });
    order.recordStakeholderSpeakingState(true);
    // The SDK reports the reply only once it stops speaking, stamped with the
    // moment it started; the next typed question is reported before it.
    order.recordConversationTurn({ id: 'question-2', createdAt: 300 });
    order.recordConversationTurn({ id: 'reply-1', createdAt: 200 });
    expect(persisted).toEqual(['question-1']);
    order.recordStakeholderSpeakingState(false);
    expect(persisted).toEqual(['question-1', 'reply-1', 'question-2']);
  });

  it('keeps arrival order between turns stamped at the same moment', () => {
    const { order, persisted } = createRecordedOrder();
    order.recordStakeholderSpeakingState(true);
    order.recordConversationTurn({ id: 'first', createdAt: 50 });
    order.recordConversationTurn({ id: 'second', createdAt: 50 });
    order.recordStakeholderSpeakingState(false);
    expect(persisted).toEqual(['first', 'second']);
  });

  it('releases held turns on demand so shutdown never drops them', () => {
    const { order, persisted } = createRecordedOrder();
    order.recordStakeholderSpeakingState(true);
    order.recordConversationTurn({ id: 'held', createdAt: 10 });
    order.beginDrain();
    expect(persisted).toEqual(['held']);
    order.beginDrain();
    order.recordConversationTurn({ id: 'late', createdAt: 20 });
    expect(persisted).toEqual(['held', 'late']);
  });
});
