import { create } from "zustand";
import type { RehearsalReadOnlyReason } from "@rehearsal/shared";
import {
	createRehearsalCountdownClockSample,
	type RehearsalCountdownClockSample,
} from "@/lib/rehearsal-countdown";
import type {
	RehearsalClock,
	RehearsalInteractionAccess,
} from "@rehearsal/shared/contracts/rehearsal";
import {
	REHEARSAL_TYPED_MESSAGE_DELIVERY_STATUS,
	REHEARSAL_TYPED_MESSAGE_PERSISTENCE_STATUS,
	type RehearsalTypedMessageDelivery,
} from "@/lib/rehearsal-typed-message";

/**
 * One turn of the Student's conversation with the Stakeholder, as the browser
 * renders it. The Rehearsal's stored `messages` rows are the record; this is
 * the view, hydrated from them and extended live as the Agent transcribes.
 */
export type ChatMessage = {
	id: string;
	role: "user" | "assistant";
	content: string;
	createdAt: string;
	/** The browser's id for a typed Student message, stored with it as Evidence. */
	clientMessageId?: string | null;
	/** Present only on a typed message this page sent, until the page reloads. */
	typedDelivery?: RehearsalTypedMessageDelivery;
};

// ─── Store ─────────────────────────────────────────────────────────────

interface ChatStore {
	// ── State ──
	messages: ChatMessage[];
	rehearsalId: string | null;
	isInteractionLocked: boolean;
	isWorkspaceReady: boolean;
	/** The server's answer for the snapshot the page last loaded. */
	stakeholderConversationAllowed: boolean;
	/** The server's reason a Rehearsal is read-only; rendered, never interpreted. */
	readOnlyReason: RehearsalReadOnlyReason;
	/**
	 * The deadline the local countdown already reached. Interaction stays
	 * locked against that deadline until a fresh snapshot moves it, so a stale
	 * snapshot can never briefly re-enable commands while the refresh is pending.
	 */
	reachedConversationDeadlineMs: number | null;
	/** Stakeholder conversation is closed: by the server, or by the countdown reaching zero. */
	isStakeholderConversationClosed: boolean;
	/** Bloqueia microfone/áudio. */
	isAudioLocked: boolean;
	/** One server clock anchored to browser monotonic time for countdown rendering. */
	rehearsalClockSample: RehearsalCountdownClockSample | null;

	// ── Actions (stable by default in Zustand) ──
	/** Adds a live turn by id; a locked conversation accepts none. */
	addRealtimeMessage: (message: ChatMessage) => void;
	/**
	 * Add a live turn, or replace the content of one already rendered.
	 *
	 * The Agent publishes Stakeholder speech as a stream that stays open for as
	 * long as the reply is being spoken, so its turn reaches the transcript as a
	 * growing series of revisions under one stream id rather than as a single
	 * finished message.
	 */
	upsertLiveAgentTranscriptMessage: (message: ChatMessage) => void;
	/** Adds a typed message this page is sending; false when interaction is locked. */
	appendRehearsalTypedMessage: (message: ChatMessage) => boolean;
	updateRehearsalTypedMessageDelivery: (
		clientMessageId: string,
		change: Partial<RehearsalTypedMessageDelivery>,
	) => void;
	/** Marks typed messages the API is known to store; a stored message was delivered. */
	confirmRehearsalTypedMessages: (clientMessageIds: Iterable<string>) => void;
	applyRehearsalInteractionSnapshot: (snapshot: {
		clock: RehearsalClock;
		interactionAccess: RehearsalInteractionAccess | null;
		readOnlyReason: RehearsalReadOnlyReason;
		/** Hydrate a new workspace in the same publication as its permissions. */
		workspace?: { rehearsalId: string; messages: ChatMessage[] };
	}) => void;
	markRehearsalConversationDeadlineReached: () => void;
	reset: () => void;
}

const initialState = {
	messages: [] as ChatMessage[],
	rehearsalId: null as string | null,
	isInteractionLocked: true,
	isWorkspaceReady: false,
	stakeholderConversationAllowed: false,
	readOnlyReason: null as RehearsalReadOnlyReason,
	reachedConversationDeadlineMs: null as number | null,
	isStakeholderConversationClosed: true,
	isAudioLocked: true,
	rehearsalClockSample: null as RehearsalCountdownClockSample | null,
};

function computeStakeholderConversationClosed(state: {
	stakeholderConversationAllowed: boolean;
	rehearsalClockSample: RehearsalCountdownClockSample | null;
	reachedConversationDeadlineMs: number | null;
}): boolean {
	return (
		!state.stakeholderConversationAllowed ||
		(state.reachedConversationDeadlineMs !== null &&
			state.rehearsalClockSample?.deadlineMs != null &&
			state.rehearsalClockSample.deadlineMs <=
				state.reachedConversationDeadlineMs)
	);
}

function projectChatInteractionLock(
	state: Pick<
		ChatStore,
		| "isWorkspaceReady"
		| "stakeholderConversationAllowed"
		| "rehearsalClockSample"
		| "reachedConversationDeadlineMs"
	>,
) {
	const isStakeholderConversationClosed =
		computeStakeholderConversationClosed(state);
	const isInteractionLocked =
		!state.isWorkspaceReady || isStakeholderConversationClosed;
	return {
		isStakeholderConversationClosed,
		isInteractionLocked,
		isAudioLocked: isInteractionLocked,
	};
}

export const useChatStore = create<ChatStore>((set) => ({
	...initialState,

	applyRehearsalInteractionSnapshot: ({
		clock,
		interactionAccess,
		readOnlyReason,
		workspace,
	}) => {
		const rehearsalClockSample = createRehearsalCountdownClockSample(
			clock,
			performance.now(),
		);
		const { deadlineMs, serverTimeMs } = rehearsalClockSample;
		// A later snapshot of the same Rehearsal never replaces the live
		// transcript; it only confirms the typed messages its Evidence contains.
		const storedClientMessageIds = workspace?.messages.flatMap((message) =>
			message.clientMessageId ? [message.clientMessageId] : [],
		);
		if (
			workspace &&
			storedClientMessageIds?.length &&
			useChatStore.getState().rehearsalId === workspace.rehearsalId
		) {
			useChatStore
				.getState()
				.confirmRehearsalTypedMessages(storedClientMessageIds);
		}
		set((previousState) => {
			const state =
				workspace && previousState.rehearsalId !== workspace.rehearsalId
					? { ...previousState, ...initialState }
					: previousState;
			const nextState = {
				...state,

				stakeholderConversationAllowed:
					interactionAccess?.stakeholderConversationAllowed === true,
				readOnlyReason,
				rehearsalClockSample,
				reachedConversationDeadlineMs:
					deadlineMs !== null && deadlineMs <= serverTimeMs
						? Math.max(
								state.reachedConversationDeadlineMs ?? deadlineMs,
								deadlineMs,
							)
						: state.reachedConversationDeadlineMs,
			};
			if (workspace && !state.isWorkspaceReady) {
				nextState.rehearsalId = workspace.rehearsalId;
				nextState.messages = workspace.messages;
				nextState.isWorkspaceReady = true;
			}
			return { ...nextState, ...projectChatInteractionLock(nextState) };
		});
	},

	markRehearsalConversationDeadlineReached: () => {
		set((state) => {
			const nextState = {
				...state,
				reachedConversationDeadlineMs:
					state.rehearsalClockSample?.deadlineMs ?? null,
			};
			return { ...nextState, ...projectChatInteractionLock(nextState) };
		});
	},

	addRealtimeMessage: (message: ChatMessage) => {
		set((s) => {
			if (s.isInteractionLocked) return s;
			if (s.messages.some((m) => m.id === message.id)) return s;
			return { messages: [...s.messages, message] };
		});
	},

	upsertLiveAgentTranscriptMessage: (message: ChatMessage) => {
		set((s) => {
			if (s.isInteractionLocked) return s;
			const index = s.messages.findIndex((m) => m.id === message.id);
			if (index === -1) return { messages: [...s.messages, message] };
			const rendered = s.messages[index];
			if (rendered.content === message.content) return s;
			const messages = [...s.messages];
			// The first revision's timestamp is when the turn started, which is what
			// orders it against the rest of the conversation.
			messages[index] = { ...rendered, content: message.content };
			return { messages };
		});
	},

	appendRehearsalTypedMessage: (message: ChatMessage) => {
		let appended = false;
		set((s) => {
			if (s.isInteractionLocked) return s;
			if (s.messages.some((m) => m.id === message.id)) return s;
			appended = true;
			return { messages: [...s.messages, message] };
		});
		return appended;
	},

	updateRehearsalTypedMessageDelivery: (clientMessageId, change) => {
		set((s) => {
			const index = s.messages.findIndex(
				(m) => m.id === clientMessageId && m.typedDelivery,
			);
			const rendered = s.messages[index];
			if (!rendered?.typedDelivery) return s;
			const messages = [...s.messages];
			messages[index] = {
				...rendered,
				typedDelivery: { ...rendered.typedDelivery, ...change },
			};
			return { messages };
		});
	},

	confirmRehearsalTypedMessages: (clientMessageIds) => {
		const confirmed = new Set(clientMessageIds);
		set((s) => {
			let changed = false;
			const messages = s.messages.map((message) => {
				const delivery = message.typedDelivery;
				if (
					!delivery ||
					!message.clientMessageId ||
					!confirmed.has(message.clientMessageId) ||
					delivery.persistenceStatus ===
						REHEARSAL_TYPED_MESSAGE_PERSISTENCE_STATUS.CONFIRMED
				) {
					return message;
				}
				changed = true;
				// A stored message reached the API, whatever the send reported.
				const sendFailed =
					delivery.deliveryStatus ===
					REHEARSAL_TYPED_MESSAGE_DELIVERY_STATUS.FAILED;
				return {
					...message,
					typedDelivery: {
						...delivery,
						persistenceStatus:
							REHEARSAL_TYPED_MESSAGE_PERSISTENCE_STATUS.CONFIRMED,
						deliveryStatus: sendFailed
							? REHEARSAL_TYPED_MESSAGE_DELIVERY_STATUS.DELIVERED
							: delivery.deliveryStatus,
						failureMessage: sendFailed ? null : delivery.failureMessage,
					},
				};
			});
			return changed ? { messages } : s;
		});
	},

	reset: () => {
		set(initialState);
	},
}));
