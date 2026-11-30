import { beforeEach, describe, expect, it } from "vitest";
import { useChatStore } from "./chat-store";
import type { RehearsalClock } from "@rehearsal/shared/contracts/rehearsal";

function applyConversationSnapshot({
	deadlineAtMs = Date.parse("2026-08-24T20:30:00.000Z"),
	serverTimeMs = deadlineAtMs - 600_000,
	stakeholderConversationAllowed = true,
}: {
	deadlineAtMs?: number;
	serverTimeMs?: number;
	stakeholderConversationAllowed?: boolean;
} = {}) {
	const clock: RehearsalClock = {
		state: "conversing",
		serverTime: new Date(serverTimeMs).toISOString(),
		readyAt: "2026-08-24T20:00:00.000Z",
		startedAt: "2026-08-24T20:20:00.000Z",
		roomDueAt: "2026-08-25T20:00:00.000Z",
		conversationDurationSeconds: 600,
		effectiveConversationEndAt: new Date(deadlineAtMs).toISOString(),
		remainingConversationSeconds: Math.max(
			0,
			Math.floor((deadlineAtMs - serverTimeMs) / 1000),
		),
		initialInteractionMode: "text",
		lifecycleVersion: 1,
	};
	const snapshot = {
		clock,
		interactionAccess: {
			stakeholderConversationAllowed,
			activityResponseEditingAllowed: true,
			finalizationRequiresConversationEndConfirmation: true,
			rehearsalStartAllowed: false,
		},
		readOnlyReason: null,
		workspace: { rehearsalId: "rehearsal-1", messages: [] },
	};
	useChatStore.getState().applyRehearsalInteractionSnapshot(snapshot);
	return snapshot;
}

describe("upsertLiveAgentTranscriptMessage", () => {
	beforeEach(() => {
		useChatStore.getState().reset();
		applyConversationSnapshot({
			serverTimeMs: Date.parse("2026-08-24T20:20:00.000Z"),
			stakeholderConversationAllowed: true,
		});
	});

	it("grows one Stakeholder turn in place under its stream id", () => {
		const startedAt = "2026-08-24T20:00:00.000Z";
		useChatStore.getState().upsertLiveAgentTranscriptMessage({
			id: "stakeholder-stream-1",
			role: "assistant",
			content: "Bom",
			createdAt: startedAt,
		});
		useChatStore.getState().upsertLiveAgentTranscriptMessage({
			id: "stakeholder-stream-1",
			role: "assistant",
			content: "Bom dia",
			createdAt: "2026-08-24T20:00:01.000Z",
		});

		expect(useChatStore.getState().messages).toEqual([
			{
				id: "stakeholder-stream-1",
				role: "assistant",
				content: "Bom dia",
				createdAt: startedAt,
			},
		]);
	});
});

describe("conversation deadline lock", () => {
	const deadlineAtMs = Date.parse("2026-08-24T20:30:00.000Z");

	beforeEach(() => {
		useChatStore.getState().reset();
		applyConversationSnapshot({
			deadlineAtMs,
			serverTimeMs: deadlineAtMs - 600_000,
			stakeholderConversationAllowed: true,
		});
	});

	it("locks interaction as soon as the countdown reaches its deadline", () => {
		expect(useChatStore.getState().isInteractionLocked).toBe(false);

		useChatStore.getState().markRehearsalConversationDeadlineReached();

		expect(useChatStore.getState().isInteractionLocked).toBe(true);
		expect(useChatStore.getState().isAudioLocked).toBe(true);
		expect(useChatStore.getState().isStakeholderConversationClosed).toBe(true);
	});

	it("keeps the lock when a stale snapshot still allows the same deadline", () => {
		useChatStore.getState().markRehearsalConversationDeadlineReached();

		applyConversationSnapshot({
			deadlineAtMs,
			serverTimeMs: deadlineAtMs - 600_000,
			stakeholderConversationAllowed: true,
		});

		expect(useChatStore.getState().isInteractionLocked).toBe(true);
	});

	it("reopens only when the server moves the deadline and still allows conversation", () => {
		useChatStore.getState().markRehearsalConversationDeadlineReached();

		applyConversationSnapshot({
			deadlineAtMs: deadlineAtMs + 600_000,
			serverTimeMs: deadlineAtMs,
			stakeholderConversationAllowed: true,
		});
		expect(useChatStore.getState().isInteractionLocked).toBe(false);

		applyConversationSnapshot({
			deadlineAtMs: deadlineAtMs + 600_000,
			serverTimeMs: deadlineAtMs,
			stakeholderConversationAllowed: false,
		});
		expect(useChatStore.getState().isInteractionLocked).toBe(true);
	});

	it("does not reopen against a stale deadline older than the one already reached", () => {
		useChatStore.getState().markRehearsalConversationDeadlineReached();
		applyConversationSnapshot({
			deadlineAtMs: deadlineAtMs - 60_000,
			serverTimeMs: deadlineAtMs - 600_000,
			stakeholderConversationAllowed: true,
		});
		expect(useChatStore.getState().isInteractionLocked).toBe(true);
	});

	it("locks an already elapsed server snapshot before the timer mounts", () => {
		applyConversationSnapshot({
			deadlineAtMs,
			serverTimeMs: deadlineAtMs,
			stakeholderConversationAllowed: true,
		});
		expect(useChatStore.getState().isInteractionLocked).toBe(true);
		expect(useChatStore.getState().isAudioLocked).toBe(true);
	});

	it("publishes the server permission and interaction locks atomically", () => {
		const inconsistentSnapshots: boolean[] = [];
		const unsubscribe = useChatStore.subscribe((state) => {
			if (!state.stakeholderConversationAllowed && !state.isInteractionLocked) {
				inconsistentSnapshots.push(true);
			}
		});
		try {
			applyConversationSnapshot({ stakeholderConversationAllowed: false });
			expect(inconsistentSnapshots).toEqual([]);
			expect(useChatStore.getState().isInteractionLocked).toBe(true);
		} finally {
			unsubscribe();
		}
	});
});

describe("workspace snapshot synchronization", () => {
	beforeEach(() => useChatStore.getState().reset());

	it("publishes the new transcript and server permissions in one update", () => {
		const snapshot = applyConversationSnapshot();
		useChatStore.getState().reset();
		const publications: {
			ready: boolean;
			locked: boolean;
			id: string | null;
		}[] = [];
		const unsubscribe = useChatStore.subscribe((state) =>
			publications.push({
				ready: state.isWorkspaceReady,
				locked: state.isInteractionLocked,
				id: state.rehearsalId,
			}),
		);
		try {
			useChatStore.getState().applyRehearsalInteractionSnapshot({
				...snapshot,
				workspace: { rehearsalId: "rehearsal-1", messages: [] },
			});
			expect(publications).toEqual([
				{ ready: true, locked: false, id: "rehearsal-1" },
			]);
		} finally {
			unsubscribe();
		}
	});

	it("preserves live revisions and the reached deadline on same-workspace refresh", () => {
		const snapshot = applyConversationSnapshot();
		const workspace = { rehearsalId: "rehearsal-1", messages: [] };
		useChatStore
			.getState()
			.applyRehearsalInteractionSnapshot({ ...snapshot, workspace });
		const message = {
			id: "live-turn",
			role: "assistant" as const,
			content: "Live reply",
			createdAt: "2026-08-24T20:20:01.000Z",
		};
		useChatStore.getState().upsertLiveAgentTranscriptMessage(message);
		useChatStore.getState().markRehearsalConversationDeadlineReached();
		useChatStore
			.getState()
			.applyRehearsalInteractionSnapshot({ ...snapshot, workspace });
		expect(useChatStore.getState().messages).toEqual([message]);
		expect(useChatStore.getState().isInteractionLocked).toBe(true);
		useChatStore.getState().applyRehearsalInteractionSnapshot({
			...snapshot,
			workspace: { rehearsalId: "rehearsal-2", messages: [] },
		});
		expect(useChatStore.getState().messages).toEqual([]);
		expect(useChatStore.getState().reachedConversationDeadlineMs).toBeNull();
		expect(useChatStore.getState().isInteractionLocked).toBe(false);
	});
});
