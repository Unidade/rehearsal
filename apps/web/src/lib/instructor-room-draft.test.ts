import {
	ACTIVITY_TYPE,
	STAKEHOLDER_CONVERSATION_BEHAVIOR_PRESET,
} from "@rehearsal/shared";
import type { ScenarioDraft } from "@rehearsal/shared/contracts/scenario";
import { describe, expect, it } from "vitest";
import {
	applyInstructorRoomDraftCommand,
	buildInstructorRoomStakeholderGenerationRequest,
	convertInstructorRoomDraftToScenarioDraft,
	createInstructorRoomActivityDraft,
	createInstructorRoomDraftEditorState,
	createInstructorRoomDefaultScenarioDraft,
	createInstructorRoomDraftFromScenarioDraft,
	findInstructorRoomDraftIssues,
	findInstructorRoomStakeholderGenerationInputGap,
	INSTRUCTOR_ROOM_DRAFT_COMMAND,
	INSTRUCTOR_ROOM_DRAFT_STEP,
	INSTRUCTOR_ROOM_STAKEHOLDER_GENERATION_STATUS,
	type InstructorRoomDraftCommand,
	type InstructorRoomDraftEditorState,
	isInstructorRoomStakeholderGenerationProposalStale,
} from "./instructor-room-draft";

const SAVED_SCENARIO_DRAFT: ScenarioDraft = {
	name: "Clínica",
	dueAt: "2026-08-16T02:59:00.000Z",
	authoringTimezone: "America/Sao_Paulo",
	conversationDurationSeconds: 900,
	stakeholder: {
		name: "Ana",
		description: null,
		systemPrompt: "Você é Ana.",
		firstMessage: "Olá.",
		avatarAssetVersionId: "avatar-1",
		backgroundAssetVersionId: "background-1",
		speechProfileId: "voice-pt",
		automaticFeedbackVisible: false,
		voiceEnabled: true,
		promptAuthoringSpecification: {
			businessScenario: "Agenda por mensagens.",
			stakeholderRole: "Recepcionista",
			interviewGoal: "Descobrir requisitos.",
			discoverableInformation: "Conflitos de horário.",
			additionalBoundaries: "",
			speechProfileId: "voice-pt",
			conversationBehaviorPreset:
				STAKEHOLDER_CONVERSATION_BEHAVIOR_PRESET.RESERVED_NOVICE,
		},
	},
	activities: [
		{
			id: "summary-id",
			title: "Resumo",
			type: ACTIVITY_TYPE.FREE_TEXT,
			required: false,
			configuration: { prompt: "Resuma os requisitos." },
		},
		{
			id: "priority-id",
			title: "Prioridade",
			type: ACTIVITY_TYPE.SINGLE_CHOICE,
			required: true,
			configuration: {
				prompt: "O que vem primeiro?",
				options: [
					{ id: "option-1", label: "Agenda" },
					{ id: "option-2", label: "Cobrança" },
					{ id: "option-3", label: "Relatórios" },
				],
				correctOptionId: "option-2",
			},
		},
	],
};

const GENERATED_FIELDS = {
	stakeholderName: "Bruna, recepcionista",
	stakeholderDescription: "Cuida da agenda.",
	firstMessage: "Bom dia!",
	systemPrompt: "Você é Bruna.",
};

function createSequentialLocalIds() {
	let sequence = 0;
	return () => {
		sequence += 1;
		return `local-${sequence}`;
	};
}

function createSavedEditorState() {
	return createInstructorRoomDraftEditorState(
		createInstructorRoomDraftFromScenarioDraft(
			SAVED_SCENARIO_DRAFT,
			createSequentialLocalIds(),
		),
	);
}

function applyCommands(
	state: InstructorRoomDraftEditorState,
	...commands: InstructorRoomDraftCommand[]
) {
	return commands.reduce(applyInstructorRoomDraftCommand, state);
}

function convertOrThrow(state: InstructorRoomDraftEditorState) {
	const converted = convertInstructorRoomDraftToScenarioDraft(state.draft);
	if (!converted.ok) throw new Error(converted.message);
	return converted.scenarioDraft;
}

describe("Instructor Room draft conversion", () => {
	it("round-trips a saved draft through the editing model unchanged", () => {
		expect(convertOrThrow(createSavedEditorState())).toEqual(
			SAVED_SCENARIO_DRAFT,
		);
	});

	it("converts the authored wall time in the Room's zone and minutes to seconds", () => {
		const state = applyCommands(createSavedEditorState(), {
			type: INSTRUCTOR_ROOM_DRAFT_COMMAND.UPDATE_ROOM_DETAILS,
			change: {
				dueAtWallTime: "2026-03-09T12:00",
				conversationDurationMinutes: "25",
			},
		});
		const sameDraftInNewYork = {
			...state.draft,
			authoringTimezone: "America/New_York",
		};
		const converted =
			convertInstructorRoomDraftToScenarioDraft(sameDraftInNewYork);
		expect(converted).toMatchObject({
			ok: true,
			scenarioDraft: {
				dueAt: "2026-03-09T16:00:00.000Z",
				conversationDurationSeconds: 1_500,
			},
		});
	});

	it.each(["0", "1.5", "", "dez"])(
		"refuses a conversation duration of %o on the details step",
		(minutes) => {
			const state = applyCommands(createSavedEditorState(), {
				type: INSTRUCTOR_ROOM_DRAFT_COMMAND.UPDATE_ROOM_DETAILS,
				change: { conversationDurationMinutes: minutes },
			});
			expect(
				convertInstructorRoomDraftToScenarioDraft(state.draft),
			).toMatchObject({
				ok: false,
				step: INSTRUCTOR_ROOM_DRAFT_STEP.DETAILS,
			});
		},
	);

	it("refuses an invalid due date and keeps the draft as it was", () => {
		const state = applyCommands(createSavedEditorState(), {
			type: INSTRUCTOR_ROOM_DRAFT_COMMAND.UPDATE_ROOM_DETAILS,
			change: { dueAtWallTime: "amanhã" },
		});
		expect(
			convertInstructorRoomDraftToScenarioDraft(state.draft),
		).toMatchObject({
			ok: false,
			step: INSTRUCTOR_ROOM_DRAFT_STEP.DETAILS,
		});
		expect(state.draft.dueAtWallTime).toBe("amanhã");
		expect(state.draft.name).toBe("Clínica");
	});
});

describe("Instructor Room Activity editing", () => {
	it("keeps the correct option by identity through reordering and removal", () => {
		const initial = createSavedEditorState();
		const choice = initial.draft.activities[1];
		if (!choice) throw new Error("missing choice Activity");
		const [agenda, cobranca, relatorios] = choice.options;
		if (!agenda || !cobranca || !relatorios) throw new Error("missing options");
		expect(choice.correctOptionId).toBe(cobranca.id);

		const state = applyCommands(
			initial,
			{
				type: INSTRUCTOR_ROOM_DRAFT_COMMAND.MOVE_ACTIVITY,
				activityId: choice.id,
				direction: -1,
			},
			{
				type: INSTRUCTOR_ROOM_DRAFT_COMMAND.REMOVE_ACTIVITY_OPTION,
				activityId: choice.id,
				optionId: agenda.id,
			},
		);
		const converted = convertOrThrow(state);
		expect(converted.activities.map((activity) => activity.title)).toEqual([
			"Prioridade",
			"Resumo",
		]);
		expect(converted.activities[0]).toMatchObject({
			configuration: {
				options: [
					{ id: "option-2", label: "Cobrança" },
					{ id: "option-3", label: "Relatórios" },
				],
				correctOptionId: "option-2",
			},
		});
	});

	it("requires choosing again after the marked option is removed", () => {
		const initial = createSavedEditorState();
		const choice = initial.draft.activities[1];
		const marked = choice?.options[1];
		if (!choice || !marked) throw new Error("missing choice Activity");
		const state = applyCommands(initial, {
			type: INSTRUCTOR_ROOM_DRAFT_COMMAND.REMOVE_ACTIVITY_OPTION,
			activityId: choice.id,
			optionId: marked.id,
		});
		expect(state.draft.activities[1]?.correctOptionId).toBeNull();
		expect(
			convertInstructorRoomDraftToScenarioDraft(state.draft),
		).toMatchObject({
			ok: false,
			step: INSTRUCTOR_ROOM_DRAFT_STEP.ACTIVITIES,
			message: "Atividade 2: marque a alternativa correta.",
		});
	});

	it("never drops below two options", () => {
		const createLocalId = createSequentialLocalIds();
		const activity = createInstructorRoomActivityDraft(
			ACTIVITY_TYPE.SINGLE_CHOICE,
			createLocalId,
		);
		const state = applyCommands(
			createSavedEditorState(),
			{ type: INSTRUCTOR_ROOM_DRAFT_COMMAND.ADD_ACTIVITY, activity },
			{
				type: INSTRUCTOR_ROOM_DRAFT_COMMAND.REMOVE_ACTIVITY_OPTION,
				activityId: activity.id,
				optionId: activity.options[0]?.id ?? "",
			},
		);
		expect(state.draft.activities.at(-1)?.options).toHaveLength(2);
	});

	it("adds, fills, and marks a new choice Activity", () => {
		const createLocalId = createSequentialLocalIds();
		const activity = createInstructorRoomActivityDraft(
			ACTIVITY_TYPE.SINGLE_CHOICE,
			() => `new-${createLocalId()}`,
		);
		const [first, second] = activity.options;
		if (!first || !second) throw new Error("missing options");
		const state = applyCommands(
			createSavedEditorState(),
			{ type: INSTRUCTOR_ROOM_DRAFT_COMMAND.ADD_ACTIVITY, activity },
			{
				type: INSTRUCTOR_ROOM_DRAFT_COMMAND.UPDATE_ACTIVITY,
				activityId: activity.id,
				change: { title: "Nova", prompt: "Qual?", required: false },
			},
			{
				type: INSTRUCTOR_ROOM_DRAFT_COMMAND.UPDATE_ACTIVITY_OPTION,
				activityId: activity.id,
				optionId: first.id,
				label: "Sim",
			},
			{
				type: INSTRUCTOR_ROOM_DRAFT_COMMAND.UPDATE_ACTIVITY_OPTION,
				activityId: activity.id,
				optionId: second.id,
				label: "Não",
			},
			{
				type: INSTRUCTOR_ROOM_DRAFT_COMMAND.SELECT_CORRECT_ACTIVITY_OPTION,
				activityId: activity.id,
				optionId: second.id,
			},
		);
		expect(convertOrThrow(state).activities.at(-1)).toEqual({
			id: "new-local-1",
			title: "Nova",
			type: ACTIVITY_TYPE.SINGLE_CHOICE,
			required: false,
			configuration: {
				prompt: "Qual?",
				options: [
					{ id: "new-local-2", label: "Sim" },
					{ id: "new-local-3", label: "Não" },
				],
				correctOptionId: "new-local-3",
			},
		});
	});
});

describe("Instructor Room Stakeholder generation", () => {
	const startGeneration = (requestId: number): InstructorRoomDraftCommand => ({
		type: INSTRUCTOR_ROOM_DRAFT_COMMAND.START_STAKEHOLDER_GENERATION,
		requestId,
	});
	const completeGeneration = (
		requestId: number,
		fields = GENERATED_FIELDS,
	): InstructorRoomDraftCommand => ({
		type: INSTRUCTOR_ROOM_DRAFT_COMMAND.COMPLETE_STAKEHOLDER_GENERATION,
		requestId,
		fields,
	});

	it("applies a result when nothing changed during the request", () => {
		const state = applyCommands(
			createSavedEditorState(),
			startGeneration(1),
			completeGeneration(1),
		);
		expect(state.draft.stakeholder).toMatchObject(GENERATED_FIELDS);
		expect(state.draft.generatedSpeechProfileId).toBe("voice-pt");
		expect(state.stakeholderGeneration.status).toBe(
			INSTRUCTOR_ROOM_STAKEHOLDER_GENERATION_STATUS.IDLE,
		);
	});

	it("turns a result into a proposal instead of replacing a field edited meanwhile", () => {
		const state = applyCommands(
			createSavedEditorState(),
			startGeneration(1),
			{
				type: INSTRUCTOR_ROOM_DRAFT_COMMAND.UPDATE_STAKEHOLDER,
				change: { firstMessage: "Editada à mão" },
			},
			completeGeneration(1),
		);
		expect(state.draft.stakeholder.firstMessage).toBe("Editada à mão");
		expect(state.draft.stakeholder.stakeholderName).toBe("Ana");
		expect(state.stakeholderGenerationProposal?.fields).toEqual(
			GENERATED_FIELDS,
		);
		expect(isInstructorRoomStakeholderGenerationProposalStale(state)).toBe(
			false,
		);

		const accepted = applyCommands(state, {
			type: INSTRUCTOR_ROOM_DRAFT_COMMAND.ACCEPT_STAKEHOLDER_GENERATION_PROPOSAL,
		});
		expect(accepted.draft.stakeholder).toMatchObject(GENERATED_FIELDS);
		expect(accepted.stakeholderGenerationProposal).toBeNull();

		const discarded = applyCommands(state, {
			type: INSTRUCTOR_ROOM_DRAFT_COMMAND.DISCARD_STAKEHOLDER_GENERATION_PROPOSAL,
		});
		expect(discarded.draft.stakeholder.firstMessage).toBe("Editada à mão");
		expect(discarded.stakeholderGenerationProposal).toBeNull();
	});

	it.each([
		[
			"a generation input",
			{
				type: INSTRUCTOR_ROOM_DRAFT_COMMAND.UPDATE_PROMPT_AUTHORING,
				change: { stakeholderRole: "Gerente" },
			},
		],
		[
			"the speech profile",
			{
				type: INSTRUCTOR_ROOM_DRAFT_COMMAND.UPDATE_STAKEHOLDER,
				change: { speechProfileId: "voice-en" },
			},
		],
	] satisfies Array<[string, InstructorRoomDraftCommand]>)(
		"makes the result a stale proposal that cannot be accepted when %s changed",
		(_, change) => {
			const state = applyCommands(
				createSavedEditorState(),
				startGeneration(1),
				change,
				completeGeneration(1),
			);
			expect(state.draft.stakeholder.stakeholderName).toBe("Ana");
			expect(isInstructorRoomStakeholderGenerationProposalStale(state)).toBe(
				true,
			);
			const accepted = applyCommands(state, {
				type: INSTRUCTOR_ROOM_DRAFT_COMMAND.ACCEPT_STAKEHOLDER_GENERATION_PROPOSAL,
			});
			expect(accepted).toBe(state);
		},
	);

	it("ignores a superseded request's result and failure", () => {
		const state = applyCommands(
			createSavedEditorState(),
			startGeneration(1),
			startGeneration(2),
			completeGeneration(1, { ...GENERATED_FIELDS, stakeholderName: "Velha" }),
			{
				type: INSTRUCTOR_ROOM_DRAFT_COMMAND.FAIL_STAKEHOLDER_GENERATION,
				requestId: 1,
				message: "falhou",
			},
		);
		expect(state.draft.stakeholder.stakeholderName).toBe("Ana");
		expect(state.stakeholderGeneration).toMatchObject({ requestId: 2 });

		const completed = applyCommands(state, completeGeneration(2));
		expect(completed.draft.stakeholder.stakeholderName).toBe(
			GENERATED_FIELDS.stakeholderName,
		);
	});

	it("refuses to save text generated for another speech profile", () => {
		const state = applyCommands(
			createSavedEditorState(),
			startGeneration(1),
			completeGeneration(1),
			{
				type: INSTRUCTOR_ROOM_DRAFT_COMMAND.UPDATE_STAKEHOLDER,
				change: { speechProfileId: "voice-en" },
			},
		);
		expect(
			convertInstructorRoomDraftToScenarioDraft(state.draft),
		).toMatchObject({
			ok: false,
			step: INSTRUCTOR_ROOM_DRAFT_STEP.PERSONA,
		});
		const rewritten = applyCommands(state, {
			type: INSTRUCTOR_ROOM_DRAFT_COMMAND.UPDATE_STAKEHOLDER,
			change: { systemPrompt: "You are Ana." },
		});
		expect(convertOrThrow(rewritten).stakeholder).toMatchObject({
			speechProfileId: "voice-en",
			promptAuthoringSpecification: { speechProfileId: "voice-en" },
		});
	});

	it("builds the request from the draft and names missing inputs", () => {
		const state = createSavedEditorState();
		expect(
			findInstructorRoomStakeholderGenerationInputGap(state.draft),
		).toBeNull();
		expect(
			buildInstructorRoomStakeholderGenerationRequest(state.draft),
		).toMatchObject({
			stakeholderRole: "Recepcionista",
			speechProfileId: "voice-pt",
			existingDraft: { stakeholderName: "Ana", systemPrompt: "Você é Ana." },
		});
		const missing = applyCommands(state, {
			type: INSTRUCTOR_ROOM_DRAFT_COMMAND.UPDATE_PROMPT_AUTHORING,
			change: { businessScenario: "  " },
		});
		expect(
			findInstructorRoomStakeholderGenerationInputGap(missing.draft),
		).not.toBeNull();
	});
});

describe("Instructor Room draft issues", () => {
	it("reports one message per step with a problem, in step order", () => {
		const state = applyCommands(
			createSavedEditorState(),
			{
				type: INSTRUCTOR_ROOM_DRAFT_COMMAND.UPDATE_ROOM_DETAILS,
				change: { name: " " },
			},
			{
				type: INSTRUCTOR_ROOM_DRAFT_COMMAND.UPDATE_STAKEHOLDER,
				change: { firstMessage: "" },
			},
		);
		expect(
			findInstructorRoomDraftIssues(state.draft).map((issue) => issue.step),
		).toEqual([
			INSTRUCTOR_ROOM_DRAFT_STEP.DETAILS,
			INSTRUCTOR_ROOM_DRAFT_STEP.PERSONA,
		]);
	});

	it("finds nothing in a saved draft, and conversion agrees with the issues", () => {
		const state = createSavedEditorState();
		expect(findInstructorRoomDraftIssues(state.draft)).toEqual([]);
		const broken = applyCommands(state, {
			type: INSTRUCTOR_ROOM_DRAFT_COMMAND.UPDATE_ROOM_DETAILS,
			change: { name: "" },
		});
		const [issue] = findInstructorRoomDraftIssues(broken.draft);
		expect(convertInstructorRoomDraftToScenarioDraft(broken.draft)).toEqual({
			ok: false,
			...issue,
		});
	});
});

describe("Instructor Room case templates", () => {
	const TEMPLATE_COMMAND = {
		type: INSTRUCTOR_ROOM_DRAFT_COMMAND.APPLY_CASE_TEMPLATE,
		roomName: "Modelo",
		stakeholderName: "Zé",
		promptAuthoring: {
			businessScenario: "Cenário do modelo.",
			stakeholderRole: "Gerente",
			interviewGoal: "Descobrir requisitos.",
			discoverableInformation: "Regras.",
			additionalBoundaries: "",
			conversationBehaviorPreset:
				STAKEHOLDER_CONVERSATION_BEHAVIOR_PRESET.SKEPTICAL_NOVICE,
		},
		replaceableNames: ["Outro modelo", "Joe"],
	} as const;

	it("fills the case and invalidates an in-flight generation's inputs", () => {
		const before = createSavedEditorState();
		const after = applyCommands(before, TEMPLATE_COMMAND);
		expect(after.draft.promptAuthoring).toEqual(
			TEMPLATE_COMMAND.promptAuthoring,
		);
		expect(after.generationInputRevision).toBe(
			before.generationInputRevision + 1,
		);
	});

	it("suggests names only where none is typed", () => {
		const blank = applyCommands(
			createSavedEditorState(),
			{
				type: INSTRUCTOR_ROOM_DRAFT_COMMAND.UPDATE_ROOM_DETAILS,
				change: { name: "" },
			},
			{
				type: INSTRUCTOR_ROOM_DRAFT_COMMAND.UPDATE_STAKEHOLDER,
				change: { stakeholderName: " " },
			},
		);
		const suggested = applyCommands(blank, TEMPLATE_COMMAND).draft;
		expect(suggested.name).toBe("Modelo");
		expect(suggested.stakeholder.stakeholderName).toBe("Zé");
		const typed = applyCommands(
			createSavedEditorState(),
			TEMPLATE_COMMAND,
		).draft;
		expect(typed.name).toBe("Clínica");
		expect(typed.stakeholder.stakeholderName).toBe("Ana");
	});

	it("replaces names an earlier template suggested", () => {
		const earlier = applyCommands(
			createSavedEditorState(),
			{
				type: INSTRUCTOR_ROOM_DRAFT_COMMAND.UPDATE_ROOM_DETAILS,
				change: { name: "Outro modelo" },
			},
			{
				type: INSTRUCTOR_ROOM_DRAFT_COMMAND.UPDATE_STAKEHOLDER,
				change: { stakeholderName: "Joe" },
			},
		);
		const after = applyCommands(earlier, TEMPLATE_COMMAND).draft;
		expect(after.name).toBe("Modelo");
		expect(after.stakeholder.stakeholderName).toBe("Zé");
	});

	it("switches voice and avatar only when the template names them", () => {
		const before = createSavedEditorState();
		const kept = applyCommands(before, TEMPLATE_COMMAND).draft.stakeholder;
		expect(kept.speechProfileId).toBe("voice-pt");
		expect(kept.avatarAssetVersionId).toBe("avatar-1");
		const switched = applyCommands(before, {
			...TEMPLATE_COMMAND,
			speechProfileId: "voice-en",
			avatarAssetVersionId: "avatar-2",
		}).draft.stakeholder;
		expect(switched.speechProfileId).toBe("voice-en");
		expect(switched.avatarAssetVersionId).toBe("avatar-2");
	});
});

describe("Instructor Room Stakeholder name", () => {
	it("is a generation input, so typing it makes an in-flight result stale", () => {
		const before = createSavedEditorState();
		const renamed = applyCommands(before, {
			type: INSTRUCTOR_ROOM_DRAFT_COMMAND.UPDATE_STAKEHOLDER,
			change: { stakeholderName: "Zé" },
		});
		expect(renamed.generationInputRevision).toBe(
			before.generationInputRevision + 1,
		);
		const unchanged = applyCommands(before, {
			type: INSTRUCTOR_ROOM_DRAFT_COMMAND.UPDATE_STAKEHOLDER,
			change: { stakeholderName: "Ana", firstMessage: "Oi." },
		});
		expect(unchanged.generationInputRevision).toBe(
			before.generationInputRevision,
		);
	});
});

describe("Instructor Room default draft", () => {
	const assets = {
		avatars: [
			{
				id: "a-1",
				label: "A",
				path: "/assets/a",
				description: null,
				gender: "male",
				provider: "x",
			},
			{
				id: "stakeholder-01:v1",
				label: "B",
				path: "/assets/b",
				description: null,
				gender: "male",
				provider: "x",
			},
		],
		backgrounds: [{ id: "bg-1", label: "Bg", path: "/assets/bg" }],
		speechProfiles: [
			{
				id: "male-en-us",
				label: "EN",
				gender: "male",
				voiceName: "v",
				language: "en",
				locale: "en-US",
			},
			{
				id: "male-pt-br",
				label: "PT",
				gender: "male",
				voiceName: "v",
				language: "pt",
				locale: "pt-BR",
			},
		],
	} as const;

	it("prefers the deliberate assets and falls back to the first one", () => {
		const draft = createInstructorRoomDefaultScenarioDraft(
			assets as never,
			new Date("2026-01-01T00:00:00.000Z"),
		);
		expect(draft.stakeholder).toMatchObject({
			avatarAssetVersionId: "stakeholder-01:v1",
			backgroundAssetVersionId: "bg-1",
			speechProfileId: "male-pt-br",
		});
		expect(draft.dueAt).toBe("2026-01-08T00:00:00.000Z");
	});
});
