import {
  REHEARSAL_MESSAGE_MODALITY,
  REHEARSAL_MESSAGE_PURPOSE,
  type RehearsalSpokenMessageRole,
} from '@rehearsal/shared';
import type { LiveAgentTranscriptAppendCommand } from '@rehearsal/shared/contracts/live-agent';

/** SDK item IDs survive write retries; browser IDs identify typed input independently. */
export function buildLiveAgentTranscriptCommand(
  item: { id: string; role: RehearsalSpokenMessageRole; content: string; clientMessageId?: string },
  isAuthoredOpening: boolean,
): LiveAgentTranscriptAppendCommand {
  return {
    role: item.role,
    content: item.content,
    agentEventId: item.id,
    clientMessageId: item.clientMessageId,
    modality: item.clientMessageId
      ? REHEARSAL_MESSAGE_MODALITY.TEXT
      : REHEARSAL_MESSAGE_MODALITY.VOICE,
    purpose: isAuthoredOpening ? REHEARSAL_MESSAGE_PURPOSE.OPENING : REHEARSAL_MESSAGE_PURPOSE.TURN,
  };
}
