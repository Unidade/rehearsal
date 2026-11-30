import type { ScenarioDraft } from "@rehearsal/shared/contracts/scenario";
import { describe, expect, it, vi } from "vitest";
import {
	INSTRUCTOR_ROOM_DRAFT_COMMAND,
	INSTRUCTOR_ROOM_DRAFT_STEP,
	INSTRUCTOR_ROOM_STAKEHOLDER_GENERATION_STATUS,
} from "@/lib/instructor-room-draft";
import { INSTRUCTOR_ROOM_NEW_DRAFT_STORAGE_KEY } from "@/lib/instructor-room-draft-storage";
import {
	createInstructorRoomAuthoringStore,
	INSTRUCTOR_ROOM_SAVE_STATUS,
	type InstructorRoomAuthoringDependencies,
} from "./instructor-room-authoring-store";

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

const BLANK: ScenarioDraft = {
	name: "",
	dueAt: "2026-08-16T02:59:00.000Z",
	authoringTimezone: "America/Sao_Paulo",
	conversationDurationSeconds: 600,
	stakeholder: {
		name: "",
		description: null,
		systemPrompt: "",
		firstMessage: "",
		avatarAssetVersionId: "avatar-1",
		backgroundAssetVersionId: "bg-1",
		speechProfileId: "voice-1",
		automaticFeedbackVisible: false,
		voiceEnabled: true,
		promptAuthoringSpecification: null,
	},
	activities: [],
};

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

function createStore({
	storage = null,
	dependencies = {},
}: {
	storage?: Storage | null;
	dependencies?: Partial<InstructorRoomAuthoringDependencies>;
} = {}) {
	return createInstructorRoomAuthoringStore({
		initialDraft: BLANK,
		localCopy: storage
			? {
					storage,
					key: INSTRUCTOR_ROOM_NEW_DRAFT_STORAGE_KEY,
					assets: ASSETS as never,
				}
			: null,
		dependencies: {
			generateStakeholderDraft: vi.fn(),
			saveScenarioDraft: vi.fn(async () => {}),
			...dependencies,
		},
	});
}

function nameTheRoom(store: ReturnType<typeof createStore>, name = "Sala") {
	store.getState().applyDraftCommand({
		type: INSTRUCTOR_ROOM_DRAFT_COMMAND.UPDATE_ROOM_DETAILS,
		change: { name },
	});
}

function fillPersona(store: ReturnType<typeof createStore>) {
	store.getState().applyDraftCommand({
		type: INSTRUCTOR_ROOM_DRAFT_COMMAND.UPDATE_STAKEHOLDER,
		change: {
			stakeholderName: "Ana",
			firstMessage: "Olá.",
			systemPrompt: "Você é Ana.",
		},
	});
}

describe("Room authoring wizard navigation", () => {
	it("refuses to leave a step with a problem and names it", () => {
		const store = createStore();
		store.getState().advanceStep();
		expect(store.getState().step).toBe(INSTRUCTOR_ROOM_DRAFT_STEP.DETAILS);
		expect(store.getState().stepNotice).toMatchObject({
			step: INSTRUCTOR_ROOM_DRAFT_STEP.DETAILS,
			message: "Dê um nome à sala.",
		});
		nameTheRoom(store);
		expect(store.getState().stepNotice).toBeNull();
		store.getState().advanceStep();
		expect(store.getState().step).toBe(INSTRUCTOR_ROOM_DRAFT_STEP.APPEARANCE);
		expect(store.getState().visitedSteps).toEqual([
			INSTRUCTOR_ROOM_DRAFT_STEP.DETAILS,
			INSTRUCTOR_ROOM_DRAFT_STEP.APPEARANCE,
		]);
	});

	it("only jumps forward over steps whose earlier steps are free of problems", () => {
		const store = createStore();
		store.getState().goToStep(INSTRUCTOR_ROOM_DRAFT_STEP.REVIEW);
		expect(store.getState().step).toBe(INSTRUCTOR_ROOM_DRAFT_STEP.DETAILS);
		nameTheRoom(store);
		store.getState().goToStep(INSTRUCTOR_ROOM_DRAFT_STEP.PERSONA);
		expect(store.getState().step).toBe(INSTRUCTOR_ROOM_DRAFT_STEP.PERSONA);
		// Persona is empty, so Activities and Review stay out of reach.
		store.getState().goToStep(INSTRUCTOR_ROOM_DRAFT_STEP.ACTIVITIES);
		expect(store.getState().step).toBe(INSTRUCTOR_ROOM_DRAFT_STEP.PERSONA);
		store.getState().retreatStep();
		expect(store.getState().step).toBe(INSTRUCTOR_ROOM_DRAFT_STEP.APPEARANCE);
	});

	it("shows the earliest problem's step when saving an incomplete draft", async () => {
		const saveScenarioDraft = vi.fn(async () => {});
		const store = createStore({ dependencies: { saveScenarioDraft } });
		await store.getState().saveDraft();
		expect(saveScenarioDraft).not.toHaveBeenCalled();
		expect(store.getState().stepNotice?.step).toBe(
			INSTRUCTOR_ROOM_DRAFT_STEP.DETAILS,
		);
	});
});

describe("Room authoring saving", () => {
	it("saves the converted draft once and is not dirty while the save leaves the page", async () => {
		let dirtyDuringSave: boolean | null = null;
		const store = createStore({
			dependencies: {
				saveScenarioDraft: async () => {
					dirtyDuringSave = store.getState().dirty;
				},
			},
		});
		nameTheRoom(store);
		fillPersona(store);
		expect(store.getState().dirty).toBe(true);
		await store.getState().saveDraft();
		expect(dirtyDuringSave).toBe(false);
		expect(store.getState().save.status).toBe(INSTRUCTOR_ROOM_SAVE_STATUS.IDLE);
	});

	it("keeps the draft dirty and shows the failure when saving throws", async () => {
		const store = createStore({
			dependencies: {
				saveScenarioDraft: async () => {
					throw new Error("Sala duplicada.");
				},
			},
		});
		nameTheRoom(store);
		fillPersona(store);
		await store.getState().saveDraft();
		expect(store.getState().dirty).toBe(true);
		expect(store.getState().save).toEqual({
			status: INSTRUCTOR_ROOM_SAVE_STATUS.FAILED,
			message: "Sala duplicada.",
		});
	});
});

describe("Room authoring local copy", () => {
	it("keeps an unsaved draft in the browser and restores it next time", () => {
		const storage = createMemoryStorage();
		const first = createStore({ storage });
		expect(first.getState().restoredFromLocalDraft).toBe(false);
		nameTheRoom(first, "Minha sala");
		const second = createStore({ storage });
		expect(second.getState().restoredFromLocalDraft).toBe(true);
		expect(second.getState().dirty).toBe(true);
		expect(second.getState().editor.draft.name).toBe("Minha sala");
	});

	it("drops the copy when the draft is back to what was opened or discarded", () => {
		const storage = createMemoryStorage();
		const store = createStore({ storage });
		nameTheRoom(store, "x");
		expect(
			storage.getItem(INSTRUCTOR_ROOM_NEW_DRAFT_STORAGE_KEY),
		).not.toBeNull();
		nameTheRoom(store, "");
		expect(storage.getItem(INSTRUCTOR_ROOM_NEW_DRAFT_STORAGE_KEY)).toBeNull();
		nameTheRoom(store, "y");
		store.getState().discardLocalDraft();
		expect(storage.getItem(INSTRUCTOR_ROOM_NEW_DRAFT_STORAGE_KEY)).toBeNull();
		expect(store.getState().editor.draft.name).toBe("");
		expect(store.getState().dirty).toBe(false);
	});

	it("clears the copy after a successful save", async () => {
		const storage = createMemoryStorage();
		const store = createStore({ storage });
		nameTheRoom(store);
		fillPersona(store);
		await store.getState().saveDraft();
		expect(storage.getItem(INSTRUCTOR_ROOM_NEW_DRAFT_STORAGE_KEY)).toBeNull();
	});
});

describe("Room authoring generation", () => {
	function fillCase(store: ReturnType<typeof createStore>) {
		store.getState().applyDraftCommand({
			type: INSTRUCTOR_ROOM_DRAFT_COMMAND.UPDATE_PROMPT_AUTHORING,
			change: {
				businessScenario: "Cenário",
				stakeholderRole: "Papel",
				interviewGoal: "Objetivo",
				discoverableInformation: "Fatos",
			},
		});
	}

	it("names missing inputs without calling the provider", async () => {
		const generateStakeholderDraft = vi.fn();
		const store = createStore({ dependencies: { generateStakeholderDraft } });
		await store.getState().generateStakeholderDraft();
		expect(generateStakeholderDraft).not.toHaveBeenCalled();
		expect(store.getState().editor.stakeholderGeneration).toMatchObject({
			status: INSTRUCTOR_ROOM_STAKEHOLDER_GENERATION_STATUS.FAILED,
		});
	});

	it("applies a generated draft to the Stakeholder fields", async () => {
		const generateStakeholderDraft = vi.fn(async () => ({
			ok: true as const,
			data: {
				stakeholderName: "Bruna",
				stakeholderDescription: "Agenda.",
				firstMessage: "Bom dia!",
				systemPrompt: "Você é Bruna.",
			},
		}));
		const store = createStore({ dependencies: { generateStakeholderDraft } });
		fillCase(store);
		await store.getState().generateStakeholderDraft();
		expect(store.getState().editor.draft.stakeholder).toMatchObject({
			stakeholderName: "Bruna",
			systemPrompt: "Você é Bruna.",
		});
		expect(store.getState().editor.stakeholderGeneration.status).toBe(
			INSTRUCTOR_ROOM_STAKEHOLDER_GENERATION_STATUS.IDLE,
		);
	});

	it("turns a thrown request into a failure message", async () => {
		const store = createStore({
			dependencies: {
				generateStakeholderDraft: async () => {
					throw new Error("offline");
				},
			},
		});
		fillCase(store);
		await store.getState().generateStakeholderDraft();
		expect(store.getState().editor.stakeholderGeneration).toEqual({
			status: INSTRUCTOR_ROOM_STAKEHOLDER_GENERATION_STATUS.FAILED,
			message: "Não foi possível gerar o stakeholder agora.",
		});
	});
});

describe("Room authoring avatar picker state", () => {
	it("clears the filter and the search together", () => {
		const store = createStore();
		store.getState().setAvatarGenderFilter("female");
		store.getState().setAvatarSearch("óculos");
		store.getState().clearAvatarFilters();
		expect(store.getState()).toMatchObject({
			avatarGenderFilter: "all",
			avatarSearch: "",
		});
	});
});
