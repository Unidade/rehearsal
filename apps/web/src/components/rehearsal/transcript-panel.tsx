import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
	REHEARSAL_READ_ONLY_REASON,
	type RehearsalReadOnlyReason,
} from "@rehearsal/shared";
import {
	conductTypedStakeholderTurn,
	type RehearsalWorkspace,
} from "@/api/rehearsals";
import {
	confirmRehearsalTypedMessagesFromEvidence,
	createRehearsalTypedMessageSender,
	REHEARSAL_TYPED_MESSAGE_DELIVERY_STATUS,
	REHEARSAL_TYPED_MESSAGE_TRANSPORT,
} from "@/lib/rehearsal-typed-message";
import { useAudioStore } from "@/stores/audio-store";
import type { ChatMessage as TranscriptEntry } from "@/stores/chat-store";
import { useChatStore } from "@/stores/chat-store";
import { Button } from "@/components/ui/button";
import { TranscriptInput } from "./transcript-input";
import { TranscriptMessage } from "./transcript-message";
import { isRehearsalTranscriptViewportFollowingLatest } from "./transcript-scroll";

const READ_ONLY_COPY = {
	[REHEARSAL_READ_ONLY_REASON.ARCHIVED]:
		"Sala arquivada pelo instrutor. Esta Rehearsal está disponível somente para leitura.",
	[REHEARSAL_READ_ONLY_REASON.COMPLETED]:
		"Esta Rehearsal foi concluída e está disponível somente para leitura.",
	[REHEARSAL_READ_ONLY_REASON.EXPIRED]:
		"O prazo desta Rehearsal terminou. O conteúdo está disponível somente para leitura.",
} satisfies Record<Exclude<RehearsalReadOnlyReason, null>, string>;

export const TranscriptPanel = memo(function TranscriptPanel({
	initialMessages = [],
	workspace,
}: {
	initialMessages?: TranscriptEntry[];
	workspace?: RehearsalWorkspace;
}) {
	const messages = useChatStore((s) => s.messages);
	const isWorkspaceReady = useChatStore((s) => s.isWorkspaceReady);
	const isInteractionLocked = useChatStore((s) => s.isInteractionLocked);
	const isStakeholderConversationClosed = useChatStore(
		(s) => s.isStakeholderConversationClosed,
	);
	const readOnlyReason = useChatStore((s) => s.readOnlyReason);
	const liveAgentConnection = useAudioStore((s) => s.liveAgentConnection);
	const isEngineOffline = useAudioStore((s) => s.isEngineOffline);
	const typedMessageSender = useMemo(
		() =>
			createRehearsalTypedMessageSender({
				createClientMessageId: () => crypto.randomUUID(),
				sendLiveTypedMessage: (text, clientMessageId) =>
					useAudioStore.getState().sendTextMessage(text, clientMessageId),
				conductApiTypedTurn: conductTypedStakeholderTurn,
				refreshRehearsalEvidence: confirmRehearsalTypedMessagesFromEvidence,
			}),
		[],
	);
	const [isFollowingLatestTurn, setIsFollowingLatestTurn] = useState(true);

	const displayedMessages = isWorkspaceReady ? messages : initialMessages;
	const stakeholderName = workspace?.avatar?.name.trim() || null;
	const roomName = workspace?.room.name ?? null;
	const messageCount = displayedMessages.length;
	// A Stakeholder reply grows in place while it is being spoken, so following
	// the conversation means following the last turn's length, not just how many
	// turns there are.
	const lastMessageLength =
		displayedMessages[messageCount - 1]?.content.length ?? 0;
	const hasLiveTextTransport = liveAgentConnection.status === "connected";
	const hasApiTextTransport =
		liveAgentConnection.status === "failed" || isEngineOffline;
	const isMessageTransportReady = hasLiveTextTransport || hasApiTextTransport;
	const typedMessageTransport = hasLiveTextTransport
		? REHEARSAL_TYPED_MESSAGE_TRANSPORT.LIVE
		: REHEARSAL_TYPED_MESSAGE_TRANSPORT.API;
	// The API answers one typed turn at a time, so the next waits for its reply.
	const isApiTypedTurnPending = messages.some(
		(message) =>
			message.typedDelivery?.transport ===
				REHEARSAL_TYPED_MESSAGE_TRANSPORT.API &&
			message.typedDelivery.deliveryStatus ===
				REHEARSAL_TYPED_MESSAGE_DELIVERY_STATUS.PENDING,
	);
	const typedMessageCommandsAvailable =
		!isInteractionLocked && isMessageTransportReady && !isApiTypedTurnPending;

	const scrollRef = useRef<HTMLDivElement | null>(null);
	const isFollowingLatestTurnRef = useRef(true);

	useEffect(() => {
		const container = scrollRef.current;
		if (!container) return;
		if (!isFollowingLatestTurnRef.current) return;
		// The last turn's length belongs in the trigger as much as the turn count
		// does: a Stakeholder reply grows in place while it is being spoken, and
		// the view has to follow it while the Student remains near the latest turn.
		if (messageCount === 0 && lastMessageLength === 0) return;
		container.scrollTo({ top: container.scrollHeight, behavior: "auto" });
	}, [messageCount, lastMessageLength]);

	const handleTranscriptScroll = () => {
		const container = scrollRef.current;
		if (!container) return;
		const isFollowingLatest =
			isRehearsalTranscriptViewportFollowingLatest(container);
		isFollowingLatestTurnRef.current = isFollowingLatest;
		setIsFollowingLatestTurn(isFollowingLatest);
	};

	const returnToLatestTranscriptTurn = () => {
		const container = scrollRef.current;
		if (!container) return;
		isFollowingLatestTurnRef.current = true;
		setIsFollowingLatestTurn(true);
		container.scrollTo({ top: container.scrollHeight, behavior: "auto" });
	};

	const handleSend = async (text: string) => {
		if (!typedMessageCommandsAvailable) return;
		await typedMessageSender.submitTypedMessage(text, typedMessageTransport);
	};

	const handleRetryTypedMessage = useCallback(
		(clientMessageId: string) => {
			if (!typedMessageCommandsAvailable) return;
			void typedMessageSender.retryTypedMessage(
				clientMessageId,
				typedMessageTransport,
			);
		},
		[typedMessageCommandsAvailable, typedMessageSender, typedMessageTransport],
	);

	return (
		<div className="flex h-full min-w-0 flex-col bg-background">
			{readOnlyReason ? (
				<p className="border-b border-amber-500/30 bg-amber-500/10 px-5 py-2 text-center text-xs text-amber-800 dark:text-amber-200">
					{READ_ONLY_COPY[readOnlyReason]}
				</p>
			) : null}

			<div className="flex items-baseline justify-between gap-3 border-b border-border/40 px-5 py-3">
				<h2 className="min-w-0 truncate text-sm font-semibold">
					{stakeholderName ?? roomName ?? "Transcrição"}
				</h2>
				<span className="shrink-0 text-xs tabular-nums text-muted-foreground">
					{messageCount} turno(s)
				</span>
			</div>

			<div className="relative min-h-0 flex-1">
				<div
					ref={scrollRef}
					onScroll={handleTranscriptScroll}
					className="h-full overflow-y-auto px-5 py-4"
				>
					<div className="mx-auto flex max-w-3xl flex-col gap-4">
						{displayedMessages.map((message) => (
							<TranscriptMessage
								key={message.id}
								message={message}
								typedMessageRetryAvailable={typedMessageCommandsAvailable}
								onRetryTypedMessage={handleRetryTypedMessage}
							/>
						))}
						{messageCount === 0 ? (
							<p className="py-8 text-center text-sm text-muted-foreground">
								A conversa aparece aqui conforme você fala ou escreve.
							</p>
						) : null}
					</div>
				</div>
				{messageCount > 0 && !isFollowingLatestTurn ? (
					<Button
						type="button"
						variant="outline"
						size="sm"
						className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-background/95 shadow-md backdrop-blur-sm"
						onClick={returnToLatestTranscriptTurn}
					>
						Ir para a mensagem mais recente
					</Button>
				) : null}
			</div>

			<TranscriptInput
				onSend={handleSend}
				disabled={!typedMessageCommandsAvailable}
				isConversationClosed={
					isWorkspaceReady && isStakeholderConversationClosed
				}
			/>
		</div>
	);
});
