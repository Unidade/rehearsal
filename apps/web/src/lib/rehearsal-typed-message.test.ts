import type {
	TypedStakeholderTurnCommand,
	TypedStakeholderTurnResult,
} from "@rehearsal/shared/contracts/conversation";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
	REHEARSAL_API_FAILURE_KIND,
	REHEARSAL_API_NETWORK_FAILURE_MESSAGE,
	type RehearsalApiResult,
} from "@/lib/api-client";
import { useChatStore } from "@/stores/chat-store";
import {
	createRehearsalTypedMessageSender,
	presentRehearsalTypedMessageDelivery,
	REHEARSAL_TYPED_MESSAGE_PRESENTATION,
	REHEARSAL_TYPED_MESSAGE_REPLY_FAILURE_MESSAGE,
	REHEARSAL_TYPED_MESSAGE_TRANSPORT,
	type RehearsalLiveTypedMessageSendResult,
} from "./rehearsal-typed-message";

type Deferred<Value> = { resolve: (value: Value) => void };

const LIVE = REHEARSAL_TYPED_MESSAGE_TRANSPORT.LIVE;
const API = REHEARSAL_TYPED_MESSAGE_TRANSPORT.API;
const settleMicrotasks = () => new Promise((resolve) => setTimeout(resolve, 0));

const networkFailure: RehearsalApiResult<TypedStakeholderTurnResult> = {
	ok: false,
	failure: {
		kind: REHEARSAL_API_FAILURE_KIND.NETWORK,
		message: REHEARSAL_API_NETWORK_FAILURE_MESSAGE,
	},
};

function createControlledTypedMessageSender() {
	let clientMessageSequence = 0;
	const liveSends: Array<
		Deferred<RehearsalLiveTypedMessageSendResult> & {
			text: string;
			clientMessageId: string;
		}
	> = [];
	const apiTurns: Array<
		Deferred<RehearsalApiResult<TypedStakeholderTurnResult>> & {
			rehearsalId: string;
			command: TypedStakeholderTurnCommand;
		}
	> = [];
	/** The client ids the API stores; reading Evidence confirms exactly these. */
	const storedClientMessageIds = new Set<string>();
	let evidenceReadable = true;
	const refreshRehearsalEvidence = vi.fn(async () => {
		if (!evidenceReadable) throw new Error("Evidence unavailable");
		useChatStore
			.getState()
			.confirmRehearsalTypedMessages(storedClientMessageIds);
	});
	const sender = createRehearsalTypedMessageSender({
		createClientMessageId: () => {
			clientMessageSequence += 1;
			return `client-message-${clientMessageSequence}`;
		},
		sendLiveTypedMessage: (text, clientMessageId) =>
			new Promise((resolve) =>
				liveSends.push({ resolve, text, clientMessageId }),
			),
		conductApiTypedTurn: (rehearsalId, command) =>
			new Promise((resolve) =>
				apiTurns.push({ resolve, rehearsalId, command }),
			),
		refreshRehearsalEvidence,
	});
	return {
		sender,
		liveSends,
		apiTurns,
		storedClientMessageIds,
		refreshRehearsalEvidence,
		makeEvidenceUnreadable: () => {
			evidenceReadable = false;
		},
	};
}

function readTypedMessage(clientMessageId: string) {
	return useChatStore
		.getState()
		.messages.find((message) => message.id === clientMessageId);
}

function presentTypedMessage(clientMessageId: string) {
	const delivery = readTypedMessage(clientMessageId)?.typedDelivery;
	if (!delivery) throw new Error(`no typed message ${clientMessageId}`);
	return presentRehearsalTypedMessageDelivery(delivery);
}

beforeEach(() => {
	useChatStore.getState().reset();
	useChatStore.setState({
		rehearsalId: "rehearsal-1",
		isWorkspaceReady: true,
		isInteractionLocked: false,
	});
});

describe("Rehearsal typed messages over the live session", () => {
	it("shows a delivered message as sent until the Agent confirms it is stored", async () => {
		const { sender, liveSends } = createControlledTypedMessageSender();
		void sender.submitTypedMessage("  Qual é o prazo?  ", LIVE);
		expect(liveSends[0]).toMatchObject({
			text: "Qual é o prazo?",
			clientMessageId: "client-message-1",
		});
		expect(presentTypedMessage("client-message-1")).toBe(
			REHEARSAL_TYPED_MESSAGE_PRESENTATION.SENDING,
		);

		liveSends[0]?.resolve({ ok: true });
		await settleMicrotasks();
		expect(presentTypedMessage("client-message-1")).toBe(
			REHEARSAL_TYPED_MESSAGE_PRESENTATION.SENT,
		);

		useChatStore.getState().confirmRehearsalTypedMessages(["client-message-1"]);
		expect(presentTypedMessage("client-message-1")).toBe(
			REHEARSAL_TYPED_MESSAGE_PRESENTATION.STORED,
		);
	});

	it.each([
		{ ok: true } as const,
		{ ok: false, message: "Desconectada." } as const,
	])(
		"keeps an early confirmation when the send resolves with %o",
		async (result) => {
			const { sender, liveSends } = createControlledTypedMessageSender();
			void sender.submitTypedMessage("Rápido", LIVE);
			useChatStore
				.getState()
				.confirmRehearsalTypedMessages(["client-message-1"]);
			liveSends[0]?.resolve(result);
			await settleMicrotasks();
			expect(presentTypedMessage("client-message-1")).toBe(
				REHEARSAL_TYPED_MESSAGE_PRESENTATION.STORED,
			);
		},
	);

	it("shows a refused send beside the message, keeps its text, and never resends it alone", async () => {
		const { sender, liveSends } = createControlledTypedMessageSender();
		void sender.submitTypedMessage("Perdida", LIVE);
		liveSends[0]?.resolve({ ok: false, message: "Desconectada." });
		await settleMicrotasks();

		expect(readTypedMessage("client-message-1")).toMatchObject({
			content: "Perdida",
			typedDelivery: { failureMessage: "Desconectada." },
		});
		expect(presentTypedMessage("client-message-1")).toBe(
			REHEARSAL_TYPED_MESSAGE_PRESENTATION.SEND_FAILED,
		);
		await settleMicrotasks();
		expect(liveSends).toHaveLength(1);
	});

	it("resends a failed message with its own client id after reading Evidence", async () => {
		const { sender, liveSends, refreshRehearsalEvidence } =
			createControlledTypedMessageSender();
		void sender.submitTypedMessage("De novo", LIVE);
		liveSends[0]?.resolve({ ok: false, message: "Desconectada." });
		await settleMicrotasks();

		void sender.retryTypedMessage("client-message-1", LIVE);
		await settleMicrotasks();
		expect(refreshRehearsalEvidence).toHaveBeenCalledOnce();
		expect(liveSends[1]).toMatchObject({
			text: "De novo",
			clientMessageId: "client-message-1",
		});
		liveSends[1]?.resolve({ ok: true });
		await settleMicrotasks();
		expect(presentTypedMessage("client-message-1")).toBe(
			REHEARSAL_TYPED_MESSAGE_PRESENTATION.SENT,
		);
	});

	it("does not resend a message Evidence already stores", async () => {
		const { sender, liveSends, storedClientMessageIds } =
			createControlledTypedMessageSender();
		void sender.submitTypedMessage("Chegou mesmo assim", LIVE);
		liveSends[0]?.resolve({ ok: false, message: "Tempo esgotado." });
		await settleMicrotasks();
		storedClientMessageIds.add("client-message-1");

		await sender.retryTypedMessage("client-message-1", LIVE);
		expect(liveSends).toHaveLength(1);
		expect(presentTypedMessage("client-message-1")).toBe(
			REHEARSAL_TYPED_MESSAGE_PRESENTATION.STORED,
		);
	});

	it("tells identical text sent twice apart by client id", async () => {
		const { sender, liveSends } = createControlledTypedMessageSender();
		void sender.submitTypedMessage("Sim", LIVE);
		void sender.submitTypedMessage("Sim", LIVE);
		for (const send of liveSends) send.resolve({ ok: true });
		await settleMicrotasks();

		useChatStore.getState().confirmRehearsalTypedMessages(["client-message-2"]);
		expect(presentTypedMessage("client-message-1")).toBe(
			REHEARSAL_TYPED_MESSAGE_PRESENTATION.SENT,
		);
		expect(presentTypedMessage("client-message-2")).toBe(
			REHEARSAL_TYPED_MESSAGE_PRESENTATION.STORED,
		);
		expect(useChatStore.getState().messages).toHaveLength(2);
	});

	it("ignores a completion after the Student leaves the Rehearsal", async () => {
		const { sender, liveSends } = createControlledTypedMessageSender();
		void sender.submitTypedMessage("Saindo", LIVE);
		useChatStore.getState().reset();
		liveSends[0]?.resolve({ ok: true });
		await settleMicrotasks();
		expect(useChatStore.getState().messages).toHaveLength(0);
	});

	it("sends nothing while the conversation is locked", async () => {
		const { sender, liveSends } = createControlledTypedMessageSender();
		useChatStore.setState({ isInteractionLocked: true });
		await sender.submitTypedMessage("Tarde demais", LIVE);
		expect(liveSends).toHaveLength(0);
		expect(useChatStore.getState().messages).toHaveLength(0);
	});
});

describe("Rehearsal typed messages through the API fallback", () => {
	it("confirms the message and shows the reply the API stored", async () => {
		const { sender, apiTurns } = createControlledTypedMessageSender();
		void sender.submitTypedMessage("Olá", API);
		expect(apiTurns[0]).toMatchObject({
			rehearsalId: "rehearsal-1",
			command: { message: "Olá", clientMessageId: "client-message-1" },
		});
		apiTurns[0]?.resolve({
			ok: true,
			data: {
				id: "reply-1",
				content: "Oi!",
				createdAt: "2026-01-01T00:00:00.000Z",
			},
		});
		await settleMicrotasks();
		expect(presentTypedMessage("client-message-1")).toBe(
			REHEARSAL_TYPED_MESSAGE_PRESENTATION.STORED,
		);
		expect(useChatStore.getState().messages.at(-1)).toMatchObject({
			id: "reply-1",
			role: "assistant",
		});
	});

	it("reports a failure before persistence as not sent", async () => {
		const { sender, apiTurns } = createControlledTypedMessageSender();
		void sender.submitTypedMessage("Não chegou", API);
		apiTurns[0]?.resolve(networkFailure);
		await settleMicrotasks();
		expect(presentTypedMessage("client-message-1")).toBe(
			REHEARSAL_TYPED_MESSAGE_PRESENTATION.SEND_FAILED,
		);
		expect(
			readTypedMessage("client-message-1")?.typedDelivery?.failureMessage,
		).toBe(REHEARSAL_API_NETWORK_FAILURE_MESSAGE);
	});

	it.each([API, LIVE])(
		"recovers a missing API reply while connected through %s",
		async (transport) => {
			const { sender, apiTurns, storedClientMessageIds } =
				createControlledTypedMessageSender();
			void sender.submitTypedMessage("Registrada", API);
			storedClientMessageIds.add("client-message-1");
			apiTurns[0]?.resolve(networkFailure);
			await settleMicrotasks();
			expect(presentTypedMessage("client-message-1")).toBe(
				REHEARSAL_TYPED_MESSAGE_PRESENTATION.REPLY_MISSING,
			);
			expect(
				readTypedMessage("client-message-1")?.typedDelivery?.failureMessage,
			).toBe(REHEARSAL_TYPED_MESSAGE_REPLY_FAILURE_MESSAGE);

			void sender.retryTypedMessage("client-message-1", transport);
			await settleMicrotasks();
			expect(apiTurns[1]?.command).toEqual({
				message: "Registrada",
				clientMessageId: "client-message-1",
			});
		},
	);

	it("concludes nothing when Evidence cannot be read", async () => {
		const { sender, apiTurns, makeEvidenceUnreadable } =
			createControlledTypedMessageSender();
		makeEvidenceUnreadable();
		void sender.submitTypedMessage("Incerta", API);
		apiTurns[0]?.resolve(networkFailure);
		await settleMicrotasks();
		expect(readTypedMessage("client-message-1")?.typedDelivery).toMatchObject({
			persistenceStatus: "unconfirmed",
			failureMessage: REHEARSAL_API_NETWORK_FAILURE_MESSAGE,
		});
		expect(apiTurns).toHaveLength(1);
	});

	it("ignores a retry while the message is still sending", async () => {
		const { sender, apiTurns } = createControlledTypedMessageSender();
		void sender.submitTypedMessage("Ainda indo", API);
		await sender.retryTypedMessage("client-message-1", API);
		expect(apiTurns).toHaveLength(1);
	});
});
