import { describe, expect, it } from "vitest";
import {
	clearStoredInstructorRoomDraft,
	readStoredInstructorRoomDraft,
	writeStoredInstructorRoomDraft,
} from "./instructor-room-draft-storage";
import { createInstructorRoomDraftFromScenarioDraft } from "./instructor-room-draft";
import type { ScenarioDraft } from "@rehearsal/shared/contracts/scenario";

function createMemoryStorage(): Storage {
	const entries = new Map<string, string>();
	return {
		get length() {
			return entries.size;
		},
		clear: () => entries.clear(),
		getItem: (key) => entries.get(key) ?? null,
		key: (index) => [...entries.keys()][index] ?? null,
		removeItem: (key) => void entries.delete(key),
		setItem: (key, value) => void entries.set(key, value),
	};
}

const ASSETS = {
	avatars: [
		{
			id: "avatar-1",
			label: "A",
			path: "/assets/a",
			description: null,
			gender: "male",
			provider: "x",
		},
	],
	backgrounds: [{ id: "bg-1", label: "Bg", path: "/assets/bg" }],
	speechProfiles: [
		{
			id: "voice-1",
			label: "V",
			gender: "male",
			voiceName: "v",
			language: "pt",
			locale: "pt-BR",
		},
	],
} as const;

const SCENARIO: ScenarioDraft = {
	name: "Sala",
	dueAt: "2026-08-16T02:59:00.000Z",
	authoringTimezone: "America/Sao_Paulo",
	conversationDurationSeconds: 600,
	stakeholder: {
		name: "Ana",
		description: null,
		systemPrompt: "Você é Ana.",
		firstMessage: "Olá.",
		avatarAssetVersionId: "avatar-1",
		backgroundAssetVersionId: "bg-1",
		speechProfileId: "voice-1",
		automaticFeedbackVisible: false,
		voiceEnabled: true,
		promptAuthoringSpecification: null,
	},
	activities: [],
};
const FALLBACK = createInstructorRoomDraftFromScenarioDraft(
	SCENARIO,
	() => "id",
);

describe("Instructor Room local draft storage", () => {
	it("round-trips a draft", () => {
		const storage = createMemoryStorage();
		const draft = { ...FALLBACK, name: "Editada" };
		writeStoredInstructorRoomDraft(storage, "k", draft);
		expect(
			readStoredInstructorRoomDraft(storage, "k", ASSETS as never, FALLBACK),
		).toEqual(draft);
		clearStoredInstructorRoomDraft(storage, "k");
		expect(
			readStoredInstructorRoomDraft(storage, "k", ASSETS as never, FALLBACK),
		).toBeNull();
	});

	it("treats blocked, damaged or foreign data as nothing stored", () => {
		const storage = createMemoryStorage();
		expect(
			readStoredInstructorRoomDraft(null, "k", ASSETS as never, FALLBACK),
		).toBeNull();
		storage.setItem("k", "{not json");
		expect(
			readStoredInstructorRoomDraft(storage, "k", ASSETS as never, FALLBACK),
		).toBeNull();
		storage.setItem("k", JSON.stringify({ version: 99, draft: FALLBACK }));
		expect(
			readStoredInstructorRoomDraft(storage, "k", ASSETS as never, FALLBACK),
		).toBeNull();
	});

	it("replaces assets the catalog no longer offers and drops text generated for a gone voice", () => {
		const storage = createMemoryStorage();
		writeStoredInstructorRoomDraft(storage, "k", {
			...FALLBACK,
			generatedSpeechProfileId: "voice-gone",
			stakeholder: {
				...FALLBACK.stakeholder,
				avatarAssetVersionId: "avatar-gone",
				speechProfileId: "voice-gone",
			},
		});
		const restored = readStoredInstructorRoomDraft(
			storage,
			"k",
			ASSETS as never,
			FALLBACK,
		);
		expect(restored?.stakeholder).toMatchObject({
			avatarAssetVersionId: "avatar-1",
			speechProfileId: "voice-1",
		});
		expect(restored?.generatedSpeechProfileId).toBeNull();
	});

	it("does not throw when storage refuses a write", () => {
		const storage = createMemoryStorage();
		storage.setItem = () => {
			throw new Error("quota");
		};
		expect(() =>
			writeStoredInstructorRoomDraft(storage, "k", FALLBACK),
		).not.toThrow();
	});
});
