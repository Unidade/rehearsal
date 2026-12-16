import { Agent, llm } from '@livekit/agents';
import {
  REHEARSAL_MESSAGE_ROLE,
  buildStakeholderPersona,
  type RehearsalMessageRole,
} from '@rehearsal/shared';
import type { LiveAgentSessionContext } from '@rehearsal/shared/contracts/live-agent';

/** The model reads the Stakeholder's own turns as its replies. */
const LIVEKIT_CHAT_ROLE_BY_REHEARSAL_MESSAGE_ROLE = {
  [REHEARSAL_MESSAGE_ROLE.STUDENT]: 'user',
  [REHEARSAL_MESSAGE_ROLE.STAKEHOLDER]: 'assistant',
  [REHEARSAL_MESSAGE_ROLE.SYSTEM]: 'system',
} as const satisfies Record<RehearsalMessageRole, llm.ChatRole>;

/**
 * The conversation so far, replayed into the model's context.
 *
 * The stored `messages` rows are the record of the Rehearsal, so the Agent's
 * chat context is built from them rather than kept only in memory. A worker
 * that restarts, or an Agent redispatched after a reconnect, resumes the same
 * conversation instead of greeting the Student a second time.
 */
function buildChatContext(context: LiveAgentSessionContext) {
  const chatCtx = llm.ChatContext.empty();
  for (const entry of context.transcript) {
    chatCtx.addMessage({
      role: LIVEKIT_CHAT_ROLE_BY_REHEARSAL_MESSAGE_ROLE[entry.role],
      content: entry.content,
      createdAt: Date.parse(entry.createdAt),
    });
  }
  return chatCtx;
}

export function createLiveAgent(context: LiveAgentSessionContext, languageModel: llm.LLM) {
  return Agent.create({
    // The same persona the API builds for a typed turn. A Rehearsal that loses
    // voice and continues as text has to keep talking to one character.
    instructions: buildStakeholderPersona(context.stakeholder, context.setup.pipeline.locale),
    chatCtx: buildChatContext(context),
    // Built from the attempt's recorded setup by `createLiveAgentSpeechPipeline`.
    llm: languageModel,
  });
}
