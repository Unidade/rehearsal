import {
	ACTIVITY_TYPE,
	STAKEHOLDER_CONVERSATION_BEHAVIOR_PRESET,
	type StakeholderPromptAuthoringSpecification,
} from "@rehearsal/shared";
import type { RehearsalAssetCatalog } from "@rehearsal/shared/contracts/rehearsal-asset";
import type { ScenarioDraft } from "@rehearsal/shared/contracts/scenario";
import type {
	StakeholderPromptAuthoringRequest,
	StakeholderPromptAuthoringResult,
} from "@rehearsal/shared/contracts/stakeholder-prompt-authoring";
import {
	formatWallTimeInZone,
	resolveViewerTimeZone,
	wallTimeInZoneToInstant,
} from "@/lib/room-due-date";

/**
 * The Instructor's Room draft while it is being edited: one typed model for
 * every editable value, separate from navigation and request status. It is
 * created from the API's `ScenarioDraft` by one conversion and turned back
 * into one by another, so the form never assembles a command from loose
 * state or FormData.
 */

export const INSTRUCTOR_ROOM_DRAFT_STEP = {
	DETAILS: 0,
	APPEARANCE: 1,
	PERSONA: 2,
	ACTIVITIES: 3,
	REVIEW: 4,
} as const;
export type InstructorRoomDraftStep =
	(typeof INSTRUCTOR_ROOM_DRAFT_STEP)[keyof typeof INSTRUCTOR_ROOM_DRAFT_STEP];

type InstructorRoomActivityType =
	(typeof ACTIVITY_TYPE)[keyof typeof ACTIVITY_TYPE];

export type InstructorRoomActivityOptionDraft = { id: string; label: string };

/** Activity and option identities stay stable through editing and persistence. */
export type InstructorRoomActivityDraft = {
	id: string;
	type: InstructorRoomActivityType;
	required: boolean;
	title: string;
	prompt: string;
	/** Kept for a free-text Activity too, so switching back keeps them. */
	options: InstructorRoomActivityOptionDraft[];
	/** Null until the Instructor marks one, or after the marked one is removed. */
	correctOptionId: string | null;
	gradingFeedback?: { correct?: string; incorrect?: string };
};

/** The Stakeholder fields AI generation writes. */
export type InstructorRoomStakeholderGeneratedFields =
	StakeholderPromptAuthoringResult;
type InstructorRoomStakeholderGeneratedFieldName =
	keyof InstructorRoomStakeholderGeneratedFields;
const INSTRUCTOR_ROOM_STAKEHOLDER_GENERATED_FIELD_NAMES = [
	"stakeholderName",
	"stakeholderDescription",
	"firstMessage",
	"systemPrompt",
] as const satisfies readonly InstructorRoomStakeholderGeneratedFieldName[];

export type InstructorRoomPromptAuthoringDraft = Omit<
	StakeholderPromptAuthoringSpecification,
	"speechProfileId"
>;

export type InstructorRoomDraft = {
	name: string;
	/** `YYYY-MM-DDTHH:MM` in `authoringTimezone`. */
	dueAtWallTime: string;
	authoringTimezone: string;
	/** As typed; converted to whole seconds only when the draft is saved. */
	conversationDurationMinutes: string;
	stakeholder: InstructorRoomStakeholderGeneratedFields & {
		avatarAssetVersionId: string;
		backgroundAssetVersionId: string;
		speechProfileId: string;
		voiceEnabled: boolean;
		automaticFeedbackVisible: boolean;
	};
	promptAuthoring: InstructorRoomPromptAuthoringDraft;
	/**
	 * The speech profile the Stakeholder text was generated for. Editing the
	 * system prompt by hand clears it; saving refuses a draft whose speech
	 * profile changed since generation, because the text is in the old language.
	 */
	generatedSpeechProfileId: string | null;
	activities: InstructorRoomActivityDraft[];
};

const DEFAULT_INSTRUCTOR_ROOM_INTERVIEW_GOAL =
	"Descobrir os problemas, regras, prioridades e necessidades do negócio para definir os requisitos de uma aplicação.";
const DEFAULT_INSTRUCTOR_ROOM_DUE_OFFSET_MS = 7 * 24 * 60 * 60 * 1000;
const DEFAULT_INSTRUCTOR_ROOM_CONVERSATION_DURATION_SECONDS = 600;

/** Converts whole minutes as typed into the API's seconds; null when not a positive integer. */
export function convertInstructorRoomDurationMinutesToSeconds(minutes: string) {
	const trimmed = minutes.trim();
	if (!/^\d+$/.test(trimmed)) return null;
	const value = Number(trimmed);
	return value >= 1 ? value * 60 : null;
}

export function convertInstructorRoomDurationSecondsToMinutes(seconds: number) {
	return String(Math.max(1, Math.round(seconds / 60)));
}

/** Converts the authored wall time in the Room's zone to the API's instant. */
export function convertInstructorRoomDueWallTimeToInstant(
	draft: Pick<InstructorRoomDraft, "dueAtWallTime" | "authoringTimezone">,
) {
	return wallTimeInZoneToInstant(draft.dueAtWallTime, draft.authoringTimezone);
}

/** Deliberate starting choices; the first catalog entry is only a fallback. */
const PREFERRED_INSTRUCTOR_ROOM_ASSET_IDS = {
	avatar: "stakeholder-01:v1",
	background: "office-executive:v1",
	speechProfile: "male-pt-br",
} as const;

function chooseInstructorRoomDefaultAsset<T extends { id: string }>(
	assets: readonly T[],
	preferredId: string,
): T {
	return assets.find((asset) => asset.id === preferredId) ?? assets[0];
}

/** A new Room's draft: blank case text, a week to the deadline, preferred assets. */
export function createInstructorRoomDefaultScenarioDraft(
	assets: RehearsalAssetCatalog,
	now: Date = new Date(),
): ScenarioDraft {
	return {
		name: "",
		dueAt: new Date(
			now.getTime() + DEFAULT_INSTRUCTOR_ROOM_DUE_OFFSET_MS,
		).toISOString(),
		authoringTimezone: resolveViewerTimeZone(),
		conversationDurationSeconds:
			DEFAULT_INSTRUCTOR_ROOM_CONVERSATION_DURATION_SECONDS,
		stakeholder: {
			name: "",
			description: null,
			systemPrompt: "",
			firstMessage: "",
			avatarAssetVersionId: chooseInstructorRoomDefaultAsset(
				assets.avatars,
				PREFERRED_INSTRUCTOR_ROOM_ASSET_IDS.avatar,
			).id,
			backgroundAssetVersionId: chooseInstructorRoomDefaultAsset(
				assets.backgrounds,
				PREFERRED_INSTRUCTOR_ROOM_ASSET_IDS.background,
			).id,
			speechProfileId: chooseInstructorRoomDefaultAsset(
				assets.speechProfiles,
				PREFERRED_INSTRUCTOR_ROOM_ASSET_IDS.speechProfile,
			).id,
			automaticFeedbackVisible: false,
			voiceEnabled: true,
			promptAuthoringSpecification: null,
		},
		activities: [],
	};
}

export function createInstructorRoomActivityDraft(
	type: InstructorRoomActivityType,
	createLocalId: () => string,
): InstructorRoomActivityDraft {
	return {
		id: createLocalId(),
		type,
		required: true,
		title: "",
		prompt: "",
		options: [
			{ id: createLocalId(), label: "" },
			{ id: createLocalId(), label: "" },
		],
		correctOptionId: null,
	};
}

/** The one conversion from the API's draft to the editing model. */
export function createInstructorRoomDraftFromScenarioDraft(
	scenarioDraft: ScenarioDraft,
	createLocalId: () => string,
	now: Date = new Date(),
): InstructorRoomDraft {
	const authoringTimezone =
		scenarioDraft.authoringTimezone ?? resolveViewerTimeZone();
	const dueAt =
		scenarioDraft.dueAt ??
		new Date(
			now.getTime() + DEFAULT_INSTRUCTOR_ROOM_DUE_OFFSET_MS,
		).toISOString();
	const specification = scenarioDraft.stakeholder.promptAuthoringSpecification;
	return {
		name: scenarioDraft.name,
		dueAtWallTime: formatWallTimeInZone(dueAt, authoringTimezone) ?? "",
		authoringTimezone,
		conversationDurationMinutes: convertInstructorRoomDurationSecondsToMinutes(
			scenarioDraft.conversationDurationSeconds ??
				DEFAULT_INSTRUCTOR_ROOM_CONVERSATION_DURATION_SECONDS,
		),
		stakeholder: {
			stakeholderName: scenarioDraft.stakeholder.name,
			stakeholderDescription: scenarioDraft.stakeholder.description ?? "",
			firstMessage: scenarioDraft.stakeholder.firstMessage,
			systemPrompt: scenarioDraft.stakeholder.systemPrompt,
			avatarAssetVersionId: scenarioDraft.stakeholder.avatarAssetVersionId,
			backgroundAssetVersionId:
				scenarioDraft.stakeholder.backgroundAssetVersionId,
			speechProfileId: scenarioDraft.stakeholder.speechProfileId,
			voiceEnabled: scenarioDraft.stakeholder.voiceEnabled,
			automaticFeedbackVisible:
				scenarioDraft.stakeholder.automaticFeedbackVisible,
		},
		promptAuthoring: {
			businessScenario: specification?.businessScenario ?? "",
			stakeholderRole: specification?.stakeholderRole ?? "",
			interviewGoal:
				specification?.interviewGoal ?? DEFAULT_INSTRUCTOR_ROOM_INTERVIEW_GOAL,
			discoverableInformation: specification?.discoverableInformation ?? "",
			additionalBoundaries: specification?.additionalBoundaries ?? "",
			conversationBehaviorPreset:
				specification?.conversationBehaviorPreset ??
				STAKEHOLDER_CONVERSATION_BEHAVIOR_PRESET.NATURAL_NOVICE,
		},
		generatedSpeechProfileId: specification?.speechProfileId ?? null,
		activities: scenarioDraft.activities.map((activity) => {
			const id = activity.id ?? createLocalId();
			if (activity.type === ACTIVITY_TYPE.FREE_TEXT) {
				return {
					...createInstructorRoomActivityDraft(
						ACTIVITY_TYPE.FREE_TEXT,
						createLocalId,
					),
					id,
					required: activity.required,
					title: activity.title,
					prompt: activity.configuration.prompt,
				};
			}
			const options = activity.configuration.options.map((option) => ({
				id: option.id,
				label: option.label,
			}));
			return {
				id,
				type: ACTIVITY_TYPE.SINGLE_CHOICE,
				required: activity.required,
				title: activity.title,
				prompt: activity.configuration.prompt,
				options,
				gradingFeedback: activity.configuration.feedback,
				correctOptionId:
					options.find(
						(option) => option.id === activity.configuration.correctOptionId,
					)?.id ?? null,
			};
		}),
	};
}

export type InstructorRoomDraftIssue = {
	step: InstructorRoomDraftStep;
	message: string;
};

export type InstructorRoomDraftConversionResult =
	| { ok: true; scenarioDraft: ScenarioDraft }
	| ({ ok: false } & InstructorRoomDraftIssue);

/** The prompt-authoring inputs as a specification, or null while any required one is empty. */
function buildInstructorRoomPromptAuthoringSpecification(
	draft: InstructorRoomDraft,
): StakeholderPromptAuthoringSpecification | null {
	const authoring = draft.promptAuthoring;
	if (
		!authoring.businessScenario.trim() ||
		!authoring.stakeholderRole.trim() ||
		!authoring.interviewGoal.trim() ||
		!authoring.discoverableInformation.trim()
	) {
		return null;
	}
	return { ...authoring, speechProfileId: draft.stakeholder.speechProfileId };
}

type InstructorRoomDetailsReading =
	| { ok: true; dueAt: string; conversationDurationSeconds: number }
	| { ok: false; message: string };

function readInstructorRoomDetails(
	draft: InstructorRoomDraft,
): InstructorRoomDetailsReading {
	if (!draft.name.trim()) {
		return { ok: false, message: "Dê um nome à sala." };
	}
	const dueAt = convertInstructorRoomDueWallTimeToInstant(draft);
	if (!dueAt) {
		return {
			ok: false,
			message: "Defina uma data e hora válidas para a sala.",
		};
	}
	const conversationDurationSeconds =
		convertInstructorRoomDurationMinutesToSeconds(
			draft.conversationDurationMinutes,
		);
	if (conversationDurationSeconds === null) {
		return {
			ok: false,
			message:
				"A duração da conversa deve ser um número inteiro de minutos, a partir de 1.",
		};
	}
	return { ok: true, dueAt, conversationDurationSeconds };
}

function findInstructorRoomPersonaIssue(draft: InstructorRoomDraft) {
	const stakeholder = draft.stakeholder;
	if (
		!stakeholder.stakeholderName.trim() ||
		!stakeholder.firstMessage.trim() ||
		!stakeholder.systemPrompt.trim()
	) {
		return "Preencha o nome, a primeira mensagem e o contexto do stakeholder.";
	}
	if (
		draft.generatedSpeechProfileId &&
		draft.generatedSpeechProfileId !== stakeholder.speechProfileId
	) {
		return "A voz mudou depois da geração. Gere o rascunho novamente para ajustar o idioma.";
	}
	return null;
}

type InstructorRoomActivitiesReading =
	| { ok: true; activities: ScenarioDraft["activities"] }
	| { ok: false; message: string };

function readInstructorRoomActivities(
	draft: InstructorRoomDraft,
): InstructorRoomActivitiesReading {
	const activities: ScenarioDraft["activities"] = [];
	for (const [index, activity] of draft.activities.entries()) {
		const label = `Atividade ${index + 1}`;
		const title = activity.title.trim();
		const prompt = activity.prompt.trim();
		if (!title || !prompt) {
			return {
				ok: false,
				message: `${label}: preencha o título e o enunciado.`,
			};
		}
		if (activity.type === ACTIVITY_TYPE.FREE_TEXT) {
			activities.push({
				title,
				type: ACTIVITY_TYPE.FREE_TEXT,
				required: activity.required,
				id: activity.id,
				configuration: { prompt },
			});
			continue;
		}
		if (
			activity.options.length < 2 ||
			activity.options.some((option) => !option.label.trim())
		) {
			return {
				ok: false,
				message: `${label}: preencha ao menos duas alternativas.`,
			};
		}
		const correctOptionIndex = activity.options.findIndex(
			(option) => option.id === activity.correctOptionId,
		);
		if (correctOptionIndex === -1) {
			return {
				ok: false,
				message: `${label}: marque a alternativa correta.`,
			};
		}
		const options = activity.options.map((option) => ({
			id: option.id,
			label: option.label.trim(),
		}));
		activities.push({
			title,
			type: ACTIVITY_TYPE.SINGLE_CHOICE,
			required: activity.required,
			id: activity.id,
			configuration: {
				prompt,
				options,
				correctOptionId: options[correctOptionIndex].id,
				feedback: activity.gradingFeedback,
			},
		});
	}
	return { ok: true, activities };
}

/**
 * What stops the draft from being saved, one message per step that has a
 * problem, in step order. The wizard reads it for progress; conversion reads
 * it so the two never disagree.
 */
export function findInstructorRoomDraftIssues(
	draft: InstructorRoomDraft,
): InstructorRoomDraftIssue[] {
	const { DETAILS, PERSONA, ACTIVITIES } = INSTRUCTOR_ROOM_DRAFT_STEP;
	const issues: InstructorRoomDraftIssue[] = [];
	const details = readInstructorRoomDetails(draft);
	if (!details.ok) issues.push({ step: DETAILS, message: details.message });
	const personaIssue = findInstructorRoomPersonaIssue(draft);
	if (personaIssue) issues.push({ step: PERSONA, message: personaIssue });
	const activities = readInstructorRoomActivities(draft);
	if (!activities.ok)
		issues.push({ step: ACTIVITIES, message: activities.message });
	return issues;
}

/**
 * The one conversion from the editing model to the API command. It refuses a
 * draft the API would reject or that would save something the Instructor did
 * not choose, naming the step to show; the draft itself is never changed.
 */
export function convertInstructorRoomDraftToScenarioDraft(
	draft: InstructorRoomDraft,
): InstructorRoomDraftConversionResult {
	const [issue] = findInstructorRoomDraftIssues(draft);
	if (issue) return { ok: false, ...issue };
	const details = readInstructorRoomDetails(draft);
	const activities = readInstructorRoomActivities(draft);
	if (!details.ok || !activities.ok) {
		// Unreachable: no issue was found, so both readings succeed.
		return {
			ok: false,
			step: INSTRUCTOR_ROOM_DRAFT_STEP.DETAILS,
			message: "O rascunho da sala é inválido.",
		};
	}
	const stakeholder = draft.stakeholder;
	return {
		ok: true,
		scenarioDraft: {
			name: draft.name,
			dueAt: details.dueAt,
			authoringTimezone: draft.authoringTimezone,
			conversationDurationSeconds: details.conversationDurationSeconds,
			stakeholder: {
				name: stakeholder.stakeholderName,
				description: stakeholder.stakeholderDescription.trim() || null,
				systemPrompt: stakeholder.systemPrompt,
				firstMessage: stakeholder.firstMessage,
				avatarAssetVersionId: stakeholder.avatarAssetVersionId,
				backgroundAssetVersionId: stakeholder.backgroundAssetVersionId,
				speechProfileId: stakeholder.speechProfileId,
				automaticFeedbackVisible: stakeholder.automaticFeedbackVisible,
				voiceEnabled: stakeholder.voiceEnabled,
				promptAuthoringSpecification:
					buildInstructorRoomPromptAuthoringSpecification(draft),
			},
			activities: activities.activities,
		},
	};
}

// ─── Editor state and commands ────────────────────────────────────────

/** A generation result that could not be applied without replacing edits. */
export type InstructorRoomStakeholderGenerationProposal = {
	fields: InstructorRoomStakeholderGeneratedFields;
	speechProfileId: string;
	/** The generation inputs it was made from; any later change makes it stale. */
	inputRevision: number;
};

export const INSTRUCTOR_ROOM_STAKEHOLDER_GENERATION_STATUS = {
	IDLE: "idle",
	GENERATING: "generating",
	FAILED: "failed",
} as const;

type InstructorRoomStakeholderGenerationRequest = {
	status: typeof INSTRUCTOR_ROOM_STAKEHOLDER_GENERATION_STATUS.GENERATING;
	requestId: number;
	speechProfileId: string;
	inputRevision: number;
	fieldRevisions: Record<InstructorRoomStakeholderGeneratedFieldName, number>;
};

export type InstructorRoomDraftEditorState = {
	draft: InstructorRoomDraft;
	/** Bumped by every change to what generation reads, the speech profile and typed name included. */
	generationInputRevision: number;
	/** Bumped by every hand edit of a generated field. */
	generatedFieldRevisions: Record<
		InstructorRoomStakeholderGeneratedFieldName,
		number
	>;
	stakeholderGeneration:
		| { status: typeof INSTRUCTOR_ROOM_STAKEHOLDER_GENERATION_STATUS.IDLE }
		| InstructorRoomStakeholderGenerationRequest
		| {
				status: typeof INSTRUCTOR_ROOM_STAKEHOLDER_GENERATION_STATUS.FAILED;
				message: string;
		  };
	stakeholderGenerationProposal: InstructorRoomStakeholderGenerationProposal | null;
};

export function createInstructorRoomDraftEditorState(
	draft: InstructorRoomDraft,
): InstructorRoomDraftEditorState {
	return {
		draft,
		generationInputRevision: 0,
		generatedFieldRevisions: {
			stakeholderName: 0,
			stakeholderDescription: 0,
			firstMessage: 0,
			systemPrompt: 0,
		},
		stakeholderGeneration: {
			status: INSTRUCTOR_ROOM_STAKEHOLDER_GENERATION_STATUS.IDLE,
		},
		stakeholderGenerationProposal: null,
	};
}

/** A proposal made from inputs that changed since cannot be accepted. */
export function isInstructorRoomStakeholderGenerationProposalStale(
	state: InstructorRoomDraftEditorState,
) {
	return (
		state.stakeholderGenerationProposal !== null &&
		state.stakeholderGenerationProposal.inputRevision !==
			state.generationInputRevision
	);
}

/** Why generation cannot start yet, or null. */
export function findInstructorRoomStakeholderGenerationInputGap(
	draft: InstructorRoomDraft,
) {
	return buildInstructorRoomPromptAuthoringSpecification(draft)
		? null
		: "Preencha o cenário, o papel, o objetivo e as informações que devem ser descobertas.";
}

/** The generation request for the current draft; call only when there is no input gap. */
export function buildInstructorRoomStakeholderGenerationRequest(
	draft: InstructorRoomDraft,
): StakeholderPromptAuthoringRequest {
	return {
		...draft.promptAuthoring,
		speechProfileId: draft.stakeholder.speechProfileId,
		existingDraft: {
			stakeholderName: draft.stakeholder.stakeholderName,
			stakeholderDescription: draft.stakeholder.stakeholderDescription,
			firstMessage: draft.stakeholder.firstMessage,
			systemPrompt: draft.stakeholder.systemPrompt,
		},
	};
}

export const INSTRUCTOR_ROOM_DRAFT_COMMAND = {
	UPDATE_ROOM_DETAILS: "update_room_details",
	UPDATE_STAKEHOLDER: "update_stakeholder",
	UPDATE_PROMPT_AUTHORING: "update_prompt_authoring",
	APPLY_CASE_TEMPLATE: "apply_case_template",
	ADD_ACTIVITY: "add_activity",
	REMOVE_ACTIVITY: "remove_activity",
	MOVE_ACTIVITY: "move_activity",
	UPDATE_ACTIVITY: "update_activity",
	ADD_ACTIVITY_OPTION: "add_activity_option",
	UPDATE_ACTIVITY_OPTION: "update_activity_option",
	REMOVE_ACTIVITY_OPTION: "remove_activity_option",
	SELECT_CORRECT_ACTIVITY_OPTION: "select_correct_activity_option",
	START_STAKEHOLDER_GENERATION: "start_stakeholder_generation",
	COMPLETE_STAKEHOLDER_GENERATION: "complete_stakeholder_generation",
	FAIL_STAKEHOLDER_GENERATION: "fail_stakeholder_generation",
	ACCEPT_STAKEHOLDER_GENERATION_PROPOSAL:
		"accept_stakeholder_generation_proposal",
	DISCARD_STAKEHOLDER_GENERATION_PROPOSAL:
		"discard_stakeholder_generation_proposal",
} as const;

type InstructorRoomDraftCommandName = typeof INSTRUCTOR_ROOM_DRAFT_COMMAND;

export type InstructorRoomDraftCommand =
	| {
			type: InstructorRoomDraftCommandName["UPDATE_ROOM_DETAILS"];
			change: Partial<
				Pick<
					InstructorRoomDraft,
					"name" | "dueAtWallTime" | "conversationDurationMinutes"
				>
			>;
	  }
	| {
			type: InstructorRoomDraftCommandName["UPDATE_STAKEHOLDER"];
			change: Partial<InstructorRoomDraft["stakeholder"]>;
	  }
	| {
			type: InstructorRoomDraftCommandName["UPDATE_PROMPT_AUTHORING"];
			change: Partial<InstructorRoomPromptAuthoringDraft>;
	  }
	| {
			type: InstructorRoomDraftCommandName["APPLY_CASE_TEMPLATE"];
			roomName: string;
			stakeholderName: string;
			promptAuthoring: InstructorRoomPromptAuthoringDraft;
			/** Names an earlier template may have filled in; they give way to this one's. */
			replaceableNames: readonly string[];
			/** Undefined keeps the draft's voice or avatar. */
			speechProfileId?: string;
			avatarAssetVersionId?: string;
	  }
	| {
			type: InstructorRoomDraftCommandName["ADD_ACTIVITY"];
			activity: InstructorRoomActivityDraft;
	  }
	| {
			type: InstructorRoomDraftCommandName["REMOVE_ACTIVITY"];
			activityId: string;
	  }
	| {
			type: InstructorRoomDraftCommandName["MOVE_ACTIVITY"];
			activityId: string;
			direction: -1 | 1;
	  }
	| {
			type: InstructorRoomDraftCommandName["UPDATE_ACTIVITY"];
			activityId: string;
			change: Partial<
				Pick<InstructorRoomActivityDraft, "title" | "prompt" | "required">
			>;
	  }
	| {
			type: InstructorRoomDraftCommandName["ADD_ACTIVITY_OPTION"];
			activityId: string;
			optionId: string;
	  }
	| {
			type: InstructorRoomDraftCommandName["UPDATE_ACTIVITY_OPTION"];
			activityId: string;
			optionId: string;
			label: string;
	  }
	| {
			type: InstructorRoomDraftCommandName["REMOVE_ACTIVITY_OPTION"];
			activityId: string;
			optionId: string;
	  }
	| {
			type: InstructorRoomDraftCommandName["SELECT_CORRECT_ACTIVITY_OPTION"];
			activityId: string;
			optionId: string;
	  }
	| {
			type: InstructorRoomDraftCommandName["START_STAKEHOLDER_GENERATION"];
			requestId: number;
	  }
	| {
			type: InstructorRoomDraftCommandName["COMPLETE_STAKEHOLDER_GENERATION"];
			requestId: number;
			fields: InstructorRoomStakeholderGeneratedFields;
	  }
	| {
			type: InstructorRoomDraftCommandName["FAIL_STAKEHOLDER_GENERATION"];
			requestId: number;
			message: string;
	  }
	| {
			type: InstructorRoomDraftCommandName["ACCEPT_STAKEHOLDER_GENERATION_PROPOSAL"];
	  }
	| {
			type: InstructorRoomDraftCommandName["DISCARD_STAKEHOLDER_GENERATION_PROPOSAL"];
	  };

function updateInstructorRoomActivity(
	state: InstructorRoomDraftEditorState,
	activityId: string,
	update: (
		activity: InstructorRoomActivityDraft,
	) => InstructorRoomActivityDraft,
): InstructorRoomDraftEditorState {
	return {
		...state,
		draft: {
			...state.draft,
			activities: state.draft.activities.map((activity) =>
				activity.id === activityId ? update(activity) : activity,
			),
		},
	};
}

function applyInstructorRoomGeneratedFields(
	state: InstructorRoomDraftEditorState,
	fields: InstructorRoomStakeholderGeneratedFields,
	speechProfileId: string,
): InstructorRoomDraftEditorState {
	return {
		...state,
		draft: {
			...state.draft,
			stakeholder: { ...state.draft.stakeholder, ...fields },
			generatedSpeechProfileId: speechProfileId,
		},
		stakeholderGenerationProposal: null,
	};
}

export function applyInstructorRoomDraftCommand(
	state: InstructorRoomDraftEditorState,
	command: InstructorRoomDraftCommand,
): InstructorRoomDraftEditorState {
	switch (command.type) {
		case INSTRUCTOR_ROOM_DRAFT_COMMAND.UPDATE_ROOM_DETAILS:
			return { ...state, draft: { ...state.draft, ...command.change } };

		case INSTRUCTOR_ROOM_DRAFT_COMMAND.UPDATE_STAKEHOLDER: {
			const generatedFieldRevisions = { ...state.generatedFieldRevisions };
			for (const fieldName of INSTRUCTOR_ROOM_STAKEHOLDER_GENERATED_FIELD_NAMES) {
				if (command.change[fieldName] !== undefined) {
					generatedFieldRevisions[fieldName] += 1;
				}
			}
			// The voice and the typed name are generation inputs as well.
			const generationInputChanged = (
				["speechProfileId", "stakeholderName"] as const
			).some(
				(fieldName) =>
					command.change[fieldName] !== undefined &&
					command.change[fieldName] !== state.draft.stakeholder[fieldName],
			);
			return {
				...state,
				draft: {
					...state.draft,
					stakeholder: { ...state.draft.stakeholder, ...command.change },
					generatedSpeechProfileId:
						command.change.systemPrompt !== undefined
							? null
							: state.draft.generatedSpeechProfileId,
				},
				generatedFieldRevisions,
				generationInputRevision:
					state.generationInputRevision + (generationInputChanged ? 1 : 0),
			};
		}

		case INSTRUCTOR_ROOM_DRAFT_COMMAND.UPDATE_PROMPT_AUTHORING:
			return {
				...state,
				draft: {
					...state.draft,
					promptAuthoring: {
						...state.draft.promptAuthoring,
						...command.change,
					},
				},
				generationInputRevision: state.generationInputRevision + 1,
			};

		case INSTRUCTOR_ROOM_DRAFT_COMMAND.APPLY_CASE_TEMPLATE: {
			// A template suggests names; it never replaces one the Instructor typed.
			const suggestName = (current: string, suggested: string) =>
				!current.trim() || command.replaceableNames.includes(current)
					? suggested
					: current;
			const stakeholder = state.draft.stakeholder;
			return {
				...state,
				draft: {
					...state.draft,
					name: suggestName(state.draft.name, command.roomName),
					stakeholder: {
						...stakeholder,
						stakeholderName: suggestName(
							stakeholder.stakeholderName,
							command.stakeholderName,
						),
						speechProfileId:
							command.speechProfileId ?? stakeholder.speechProfileId,
						avatarAssetVersionId:
							command.avatarAssetVersionId ?? stakeholder.avatarAssetVersionId,
					},
					promptAuthoring: { ...command.promptAuthoring },
				},
				generationInputRevision: state.generationInputRevision + 1,
			};
		}

		case INSTRUCTOR_ROOM_DRAFT_COMMAND.ADD_ACTIVITY:
			return {
				...state,
				draft: {
					...state.draft,
					activities: [...state.draft.activities, command.activity],
				},
			};

		case INSTRUCTOR_ROOM_DRAFT_COMMAND.REMOVE_ACTIVITY:
			return {
				...state,
				draft: {
					...state.draft,
					activities: state.draft.activities.filter(
						(activity) => activity.id !== command.activityId,
					),
				},
			};

		case INSTRUCTOR_ROOM_DRAFT_COMMAND.MOVE_ACTIVITY: {
			const activities = [...state.draft.activities];
			const index = activities.findIndex(
				(activity) => activity.id === command.activityId,
			);
			const target = index + command.direction;
			if (index === -1 || target < 0 || target >= activities.length) {
				return state;
			}
			[activities[index], activities[target]] = [
				activities[target],
				activities[index],
			];
			return { ...state, draft: { ...state.draft, activities } };
		}

		case INSTRUCTOR_ROOM_DRAFT_COMMAND.UPDATE_ACTIVITY:
			return updateInstructorRoomActivity(
				state,
				command.activityId,
				(activity) => ({ ...activity, ...command.change }),
			);

		case INSTRUCTOR_ROOM_DRAFT_COMMAND.ADD_ACTIVITY_OPTION:
			return updateInstructorRoomActivity(
				state,
				command.activityId,
				(activity) => ({
					...activity,
					options: [...activity.options, { id: command.optionId, label: "" }],
				}),
			);

		case INSTRUCTOR_ROOM_DRAFT_COMMAND.UPDATE_ACTIVITY_OPTION:
			return updateInstructorRoomActivity(
				state,
				command.activityId,
				(activity) => ({
					...activity,
					options: activity.options.map((option) =>
						option.id === command.optionId
							? { ...option, label: command.label }
							: option,
					),
				}),
			);

		case INSTRUCTOR_ROOM_DRAFT_COMMAND.REMOVE_ACTIVITY_OPTION:
			return updateInstructorRoomActivity(
				state,
				command.activityId,
				(activity) =>
					activity.options.length <= 2
						? activity
						: {
								...activity,
								options: activity.options.filter(
									(option) => option.id !== command.optionId,
								),
								// Removing the marked option never silently marks another.
								correctOptionId:
									activity.correctOptionId === command.optionId
										? null
										: activity.correctOptionId,
							},
			);

		case INSTRUCTOR_ROOM_DRAFT_COMMAND.SELECT_CORRECT_ACTIVITY_OPTION:
			return updateInstructorRoomActivity(
				state,
				command.activityId,
				(activity) =>
					activity.options.some((option) => option.id === command.optionId)
						? { ...activity, correctOptionId: command.optionId }
						: activity,
			);

		case INSTRUCTOR_ROOM_DRAFT_COMMAND.START_STAKEHOLDER_GENERATION:
			// A newer request supersedes any in flight; its result is ignored.
			return {
				...state,
				stakeholderGeneration: {
					status: INSTRUCTOR_ROOM_STAKEHOLDER_GENERATION_STATUS.GENERATING,
					requestId: command.requestId,
					speechProfileId: state.draft.stakeholder.speechProfileId,
					inputRevision: state.generationInputRevision,
					fieldRevisions: { ...state.generatedFieldRevisions },
				},
				stakeholderGenerationProposal: null,
			};

		case INSTRUCTOR_ROOM_DRAFT_COMMAND.COMPLETE_STAKEHOLDER_GENERATION: {
			const request = state.stakeholderGeneration;
			if (
				request.status !==
					INSTRUCTOR_ROOM_STAKEHOLDER_GENERATION_STATUS.GENERATING ||
				request.requestId !== command.requestId
			) {
				return state;
			}
			const settled = {
				...state,
				stakeholderGeneration: {
					status: INSTRUCTOR_ROOM_STAKEHOLDER_GENERATION_STATUS.IDLE,
				},
			};
			const destinationEdited =
				INSTRUCTOR_ROOM_STAKEHOLDER_GENERATED_FIELD_NAMES.some(
					(fieldName) =>
						request.fieldRevisions[fieldName] !==
						state.generatedFieldRevisions[fieldName],
				);
			if (
				!destinationEdited &&
				request.inputRevision === state.generationInputRevision
			) {
				return applyInstructorRoomGeneratedFields(
					settled,
					command.fields,
					request.speechProfileId,
				);
			}
			return {
				...settled,
				stakeholderGenerationProposal: {
					fields: command.fields,
					speechProfileId: request.speechProfileId,
					inputRevision: request.inputRevision,
				},
			};
		}

		case INSTRUCTOR_ROOM_DRAFT_COMMAND.FAIL_STAKEHOLDER_GENERATION: {
			const request = state.stakeholderGeneration;
			if (
				request.status !==
					INSTRUCTOR_ROOM_STAKEHOLDER_GENERATION_STATUS.GENERATING ||
				request.requestId !== command.requestId
			) {
				return state;
			}
			return {
				...state,
				stakeholderGeneration: {
					status: INSTRUCTOR_ROOM_STAKEHOLDER_GENERATION_STATUS.FAILED,
					message: command.message,
				},
			};
		}

		case INSTRUCTOR_ROOM_DRAFT_COMMAND.ACCEPT_STAKEHOLDER_GENERATION_PROPOSAL: {
			const proposal = state.stakeholderGenerationProposal;
			if (
				!proposal ||
				isInstructorRoomStakeholderGenerationProposalStale(state)
			) {
				return state;
			}
			return applyInstructorRoomGeneratedFields(
				state,
				proposal.fields,
				proposal.speechProfileId,
			);
		}

		case INSTRUCTOR_ROOM_DRAFT_COMMAND.DISCARD_STAKEHOLDER_GENERATION_PROPOSAL:
			return { ...state, stakeholderGenerationProposal: null };
	}
}
