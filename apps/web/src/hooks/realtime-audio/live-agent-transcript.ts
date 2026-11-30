import type { ChatMessage } from "@/stores/chat-store";

const ATTRIBUTE_TRANSCRIPTION_FINAL = "lk.transcription_final";

interface LiveAgentTranscriptReader {
	info: {
		id: string;
		attributes?: Record<string, string>;
	};
	[Symbol.asyncIterator](): AsyncIterator<string>;
}

export type LiveAgentTranscriptTurn = Omit<ChatMessage, "createdAt">;

/**
 * Stream one LiveKit transcription stream into the transcript as it arrives.
 *
 * The two sides reach the browser in different shapes. Student STT is published
 * as whole snapshots, and only the run marked `lk.transcription_final` is a
 * turn — the interim ones would just make the Student's own words flicker.
 * Stakeholder speech is published as a *delta* stream that the Agent paces to
 * match what it is currently saying, and closing it is its final signal
 * (rtc-node cannot update attributes when closing a TextStreamWriter, so
 * requiring `lk.transcription_final` for both would drop every reply).
 *
 * That pacing is why this reads chunk by chunk instead of awaiting the whole
 * stream: a reply's stream stays open for as long as the Stakeholder keeps
 * talking, so buffering it to completion means the Student watches the avatar
 * speak a paragraph before a single word of it reaches the transcript.
 * `onTurnProgress` is called for every chunk with the text so far, so the reply
 * renders as it is spoken.
 */
export async function streamLiveAgentTranscript({
	reader,
	senderIdentity,
	studentIdentity,
	onTurnProgress,
}: {
	reader: LiveAgentTranscriptReader;
	senderIdentity: string;
	studentIdentity: string;
	onTurnProgress: (turn: LiveAgentTranscriptTurn) => void;
}): Promise<LiveAgentTranscriptTurn | null> {
	const isStudent = senderIdentity === studentIdentity;
	if (
		isStudent &&
		reader.info.attributes?.[ATTRIBUTE_TRANSCRIPTION_FINAL] !== "true"
	) {
		return null;
	}

	const role = isStudent ? "user" : "assistant";
	let received = "";
	let published = "";
	for await (const chunk of reader) {
		received += chunk;
		const content = received.trim();
		// A leading-whitespace chunk carries no word yet; publishing it would put
		// an empty bubble in the transcript ahead of the first syllable.
		if (!content || content === published) continue;
		published = content;
		onTurnProgress({ id: reader.info.id, role, content });
	}

	const content = received.trim();
	if (!content) return null;
	return { id: reader.info.id, role, content };
}
