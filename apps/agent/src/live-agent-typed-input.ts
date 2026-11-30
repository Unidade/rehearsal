import { llm, type voice } from '@livekit/agents';
import {
  REHEARSAL_TYPED_MESSAGE_CLIENT_ID_ATTRIBUTE,
  RehearsalTypedMessageClientIdSchema,
  type RehearsalTypedMessageClientId,
} from '@rehearsal/shared';

/** Where a typed turn keeps the browser's client id on its conversation item. */
const LIVE_AGENT_TYPED_MESSAGE_CLIENT_ID_EXTRA_KEY = 'rehearsalTypedMessageClientId';

/**
 * Answers typed input the way the SDK's default does — interrupt, then reply —
 * but builds the Student's conversation item itself, so the client id the
 * browser attached to the `lk.chat` stream stays on that item. The item the
 * session later reports through `ConversationItemAdded` is this same object,
 * which is how the stored transcript row gets the id. A missing or malformed id
 * still answers the turn; it is stored without one.
 */
export const answerLiveAgentTypedInput: voice.TextInputCallback = (session, event) => {
  session.interrupt();
  session.generateReply({
    userInput: createLiveAgentTypedInputMessage(event.text, event.info?.attributes),
  });
};

export function createLiveAgentTypedInputMessage(
  text: string,
  attributes: Record<string, string> | undefined,
) {
  const clientMessageId = RehearsalTypedMessageClientIdSchema.safeParse(
    attributes?.[REHEARSAL_TYPED_MESSAGE_CLIENT_ID_ATTRIBUTE],
  );
  return new llm.ChatMessage({
    role: 'user',
    content: text,
    extra: clientMessageId.success
      ? { [LIVE_AGENT_TYPED_MESSAGE_CLIENT_ID_EXTRA_KEY]: clientMessageId.data }
      : {},
  });
}

export function readLiveAgentTypedMessageClientId(
  item: Pick<llm.ChatMessage, 'extra'>,
): RehearsalTypedMessageClientId | undefined {
  const clientMessageId = RehearsalTypedMessageClientIdSchema.safeParse(
    item.extra[LIVE_AGENT_TYPED_MESSAGE_CLIENT_ID_EXTRA_KEY],
  );
  return clientMessageId.success ? clientMessageId.data : undefined;
}
