import type {
	TypedStakeholderTurnCommand,
	TypedStakeholderTurnResult,
} from "@rehearsal/shared/contracts/conversation";
import { getRehearsalWorkspaceSnapshot } from "@/api/rehearsals";
import type { RehearsalApiResult } from "@/lib/api-client";
import { useChatStore } from "@/stores/chat-store";

/** Which channel carries a typed message to the Stakeholder. */
export const REHEARSAL_TYPED_MESSAGE_TRANSPORT = {
	/** The LiveKit `lk.chat` stream; the Agent stores the turn. */
	LIVE: "live",
	/** The Fastify typed-turn endpoint, used when no live session is open. */
	API: "api",
} as const;
export type RehearsalTypedMessageTransport =
	(typeof REHEARSAL_TYPED_MESSAGE_TRANSPORT)[keyof typeof REHEARSAL_TYPED_MESSAGE_TRANSPORT];

/** Whether the transport accepted the message; never a claim that it is stored. */
export const REHEARSAL_TYPED_MESSAGE_DELIVERY_STATUS = {
	PENDING: "pending",
	DELIVERED: "delivered",
	FAILED: "failed",
} as const;
export type RehearsalTypedMessageDeliveryStatus =
	(typeof REHEARSAL_TYPED_MESSAGE_DELIVERY_STATUS)[keyof typeof REHEARSAL_TYPED_MESSAGE_DELIVERY_STATUS];

/**
 * Whether the API is known to store the message as Evidence. Only an API
 * answer, the Agent's acknowledgement of one, or a snapshot that contains the
 * client id confirms it.
 */
export const REHEARSAL_TYPED_MESSAGE_PERSISTENCE_STATUS = {
	UNCONFIRMED: "unconfirmed",
	CONFIRMED: "confirmed",
} as const;
export type RehearsalTypedMessagePersistenceStatus =
	(typeof REHEARSAL_TYPED_MESSAGE_PERSISTENCE_STATUS)[keyof typeof REHEARSAL_TYPED_MESSAGE_PERSISTENCE_STATUS];

export type RehearsalTypedMessageDelivery = {
	transport: RehearsalTypedMessageTransport;
	deliveryStatus: RehearsalTypedMessageDeliveryStatus;
	persistenceStatus: RehearsalTypedMessagePersistenceStatus;
	/** What went wrong with the last attempt; set means the Student may retry. */
	failureMessage: string | null;
};

export type RehearsalLiveTypedMessageSendResult =
	| { ok: true }
	| { ok: false; message: string };

export const REHEARSAL_TYPED_MESSAGE_LIVE_SEND_FAILURE_MESSAGE =
	"Não foi possível enviar a mensagem. Tente novamente.";
export const REHEARSAL_TYPED_MESSAGE_REPLY_FAILURE_MESSAGE =
	"Sua mensagem foi registrada, mas a resposta da Stakeholder não chegou. Tente novamente para recebê-la.";

/**
 * Sends the Student's typed messages and keeps each one's delivery and
 * persistence state honest. Every submission gets a client id that travels
 * with every send of it, so the API stores it once and the browser recognizes
 * it in Evidence by identity, even when the same text is sent twice.
 *
 * Completions apply only while the chat store still holds the Rehearsal that
 * started them. A failed API turn is reconciled against Evidence before its
 * state is shown, because the API stores the Student's message before it asks
 * for the reply. Nothing is ever resent automatically: a retry is the
 * Student's explicit command, and it reads Evidence first.
 */
export function createRehearsalTypedMessageSender(dependencies: {
	createClientMessageId: () => string;
	sendLiveTypedMessage: (
		text: string,
		clientMessageId: string,
	) => Promise<RehearsalLiveTypedMessageSendResult>;
	conductApiTypedTurn: (
		rehearsalId: string,
		command: TypedStakeholderTurnCommand,
	) => Promise<RehearsalApiResult<TypedStakeholderTurnResult>>;
	/** Reloads the workspace snapshot, which confirms stored client ids. */
	refreshRehearsalEvidence: () => Promise<unknown>;
}) {
	const chat = () => useChatStore.getState();

	function readTypedDelivery(clientMessageId: string) {
		return chat().messages.find((message) => message.id === clientMessageId)
			?.typedDelivery;
	}

	async function refreshEvidence() {
		try {
			await dependencies.refreshRehearsalEvidence();
		} catch {
			// Persistence stays unconfirmed; nothing is concluded from a failed read.
		}
	}

	async function deliverLive(
		rehearsalId: string,
		clientMessageId: string,
		text: string,
	) {
		let result: RehearsalLiveTypedMessageSendResult;
		try {
			result = await dependencies.sendLiveTypedMessage(text, clientMessageId);
		} catch {
			result = {
				ok: false,
				message: REHEARSAL_TYPED_MESSAGE_LIVE_SEND_FAILURE_MESSAGE,
			};
		}
		if (chat().rehearsalId !== rehearsalId) return;
		const confirmed =
			readTypedDelivery(clientMessageId)?.persistenceStatus ===
			REHEARSAL_TYPED_MESSAGE_PERSISTENCE_STATUS.CONFIRMED;
		chat().updateRehearsalTypedMessageDelivery(
			clientMessageId,
			result.ok || confirmed
				? {
						deliveryStatus: REHEARSAL_TYPED_MESSAGE_DELIVERY_STATUS.DELIVERED,
						failureMessage: null,
					}
				: {
						deliveryStatus: REHEARSAL_TYPED_MESSAGE_DELIVERY_STATUS.FAILED,
						failureMessage: result.message,
					},
		);
	}

	async function deliverThroughApi(
		rehearsalId: string,
		clientMessageId: string,
		text: string,
	) {
		let result: RehearsalApiResult<TypedStakeholderTurnResult> | null;
		try {
			result = await dependencies.conductApiTypedTurn(rehearsalId, {
				message: text,
				clientMessageId,
			});
		} catch {
			result = null;
		}
		if (chat().rehearsalId !== rehearsalId) return;
		if (result?.ok) {
			chat().confirmRehearsalTypedMessages([clientMessageId]);
			chat().updateRehearsalTypedMessageDelivery(clientMessageId, {
				deliveryStatus: REHEARSAL_TYPED_MESSAGE_DELIVERY_STATUS.DELIVERED,
				failureMessage: null,
			});
			chat().addRealtimeMessage({
				id: result.data.id,
				role: "assistant",
				content: result.data.content,
				createdAt: result.data.createdAt,
			});
			return;
		}

		await refreshEvidence();
		if (chat().rehearsalId !== rehearsalId) return;
		const stored =
			readTypedDelivery(clientMessageId)?.persistenceStatus ===
			REHEARSAL_TYPED_MESSAGE_PERSISTENCE_STATUS.CONFIRMED;
		chat().updateRehearsalTypedMessageDelivery(clientMessageId, {
			deliveryStatus: stored
				? REHEARSAL_TYPED_MESSAGE_DELIVERY_STATUS.DELIVERED
				: REHEARSAL_TYPED_MESSAGE_DELIVERY_STATUS.FAILED,
			failureMessage: stored
				? REHEARSAL_TYPED_MESSAGE_REPLY_FAILURE_MESSAGE
				: (result?.failure.message ??
					REHEARSAL_TYPED_MESSAGE_LIVE_SEND_FAILURE_MESSAGE),
		});
	}

	function deliver(
		rehearsalId: string,
		clientMessageId: string,
		text: string,
		transport: RehearsalTypedMessageTransport,
	) {
		chat().updateRehearsalTypedMessageDelivery(clientMessageId, {
			transport,
			deliveryStatus: REHEARSAL_TYPED_MESSAGE_DELIVERY_STATUS.PENDING,
			failureMessage: null,
		});
		return transport === REHEARSAL_TYPED_MESSAGE_TRANSPORT.LIVE
			? deliverLive(rehearsalId, clientMessageId, text)
			: deliverThroughApi(rehearsalId, clientMessageId, text);
	}

	return {
		async submitTypedMessage(
			text: string,
			transport: RehearsalTypedMessageTransport,
		) {
			const content = text.trim();
			const rehearsalId = chat().rehearsalId;
			if (!content || !rehearsalId) return;
			const clientMessageId = dependencies.createClientMessageId();
			const appended = chat().appendRehearsalTypedMessage({
				id: clientMessageId,
				clientMessageId,
				role: "user",
				content,
				createdAt: new Date().toISOString(),
				typedDelivery: {
					transport,
					deliveryStatus: REHEARSAL_TYPED_MESSAGE_DELIVERY_STATUS.PENDING,
					persistenceStatus:
						REHEARSAL_TYPED_MESSAGE_PERSISTENCE_STATUS.UNCONFIRMED,
					failureMessage: null,
				},
			});
			if (!appended) return;
			await deliver(rehearsalId, clientMessageId, content, transport);
		},

		/**
		 * Resends one message with its original client id, so the API stores it
		 * at most once. A live message already in Evidence is not resent; an API
		 * message is, because that resend is what fetches the missing reply.
		 */
		async retryTypedMessage(
			clientMessageId: string,
			transport: RehearsalTypedMessageTransport,
		) {
			const rehearsalId = chat().rehearsalId;
			const message = chat().messages.find(
				(candidate) => candidate.id === clientMessageId,
			);
			const delivery = message?.typedDelivery;
			if (
				!rehearsalId ||
				!message ||
				!delivery ||
				delivery.failureMessage === null ||
				delivery.deliveryStatus ===
					REHEARSAL_TYPED_MESSAGE_DELIVERY_STATUS.PENDING
			) {
				return;
			}
			chat().updateRehearsalTypedMessageDelivery(clientMessageId, {
				deliveryStatus: REHEARSAL_TYPED_MESSAGE_DELIVERY_STATUS.PENDING,
				failureMessage: null,
			});
			await refreshEvidence();
			if (chat().rehearsalId !== rehearsalId) return;
			const stored =
				readTypedDelivery(clientMessageId)?.persistenceStatus ===
				REHEARSAL_TYPED_MESSAGE_PERSISTENCE_STATUS.CONFIRMED;
			// A reconnect cannot fetch the original API reply over LiveKit.
			if (delivery.transport === REHEARSAL_TYPED_MESSAGE_TRANSPORT.API) {
				await deliver(
					rehearsalId,
					clientMessageId,
					message.content,
					delivery.transport,
				);
				return;
			}
			if (stored) {
				chat().updateRehearsalTypedMessageDelivery(clientMessageId, {
					deliveryStatus: REHEARSAL_TYPED_MESSAGE_DELIVERY_STATUS.DELIVERED,
				});
				return;
			}
			await deliver(rehearsalId, clientMessageId, message.content, transport);
		},
	};
}

/**
 * Reads the Rehearsal's stored Evidence and confirms the typed messages it
 * contains. Rejects when Evidence cannot be read, so nothing is concluded.
 */
export async function confirmRehearsalTypedMessagesFromEvidence() {
	const rehearsalId = useChatStore.getState().rehearsalId;
	if (!rehearsalId) return;
	const snapshot = await getRehearsalWorkspaceSnapshot(rehearsalId);
	if (!snapshot.ok) throw new Error("Rehearsal Evidence is unavailable");
	if (useChatStore.getState().rehearsalId !== rehearsalId) return;
	useChatStore
		.getState()
		.confirmRehearsalTypedMessages(
			snapshot.rehearsal.messages.flatMap((message) =>
				message.clientMessageId ? [message.clientMessageId] : [],
			),
		);
}

/** What the transcript says about one typed message this page sent. */
export const REHEARSAL_TYPED_MESSAGE_PRESENTATION = {
	SENDING: "sending",
	SEND_FAILED: "send_failed",
	SENT: "sent",
	STORED: "stored",
	REPLY_MISSING: "reply_missing",
} as const;
export type RehearsalTypedMessagePresentation =
	(typeof REHEARSAL_TYPED_MESSAGE_PRESENTATION)[keyof typeof REHEARSAL_TYPED_MESSAGE_PRESENTATION];

export function presentRehearsalTypedMessageDelivery(
	delivery: RehearsalTypedMessageDelivery,
): RehearsalTypedMessagePresentation {
	if (
		delivery.deliveryStatus === REHEARSAL_TYPED_MESSAGE_DELIVERY_STATUS.PENDING
	) {
		return REHEARSAL_TYPED_MESSAGE_PRESENTATION.SENDING;
	}
	if (
		delivery.deliveryStatus === REHEARSAL_TYPED_MESSAGE_DELIVERY_STATUS.FAILED
	) {
		return REHEARSAL_TYPED_MESSAGE_PRESENTATION.SEND_FAILED;
	}
	if (delivery.failureMessage !== null) {
		return REHEARSAL_TYPED_MESSAGE_PRESENTATION.REPLY_MISSING;
	}
	return delivery.persistenceStatus ===
		REHEARSAL_TYPED_MESSAGE_PERSISTENCE_STATUS.CONFIRMED
		? REHEARSAL_TYPED_MESSAGE_PRESENTATION.STORED
		: REHEARSAL_TYPED_MESSAGE_PRESENTATION.SENT;
}

export type RehearsalTypedMessageSender = ReturnType<
	typeof createRehearsalTypedMessageSender
>;
