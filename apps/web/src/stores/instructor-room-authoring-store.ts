import {
	STAKEHOLDER_PROMPT_AUTHORING_HTTP_ERROR_CODE,
	StakeholderPromptAuthoringHttpErrorResponseSchema,
	type StakeholderPromptAuthoringRequest,
	type StakeholderPromptAuthoringResult,
} from "@rehearsal/shared/contracts/stakeholder-prompt-authoring";
import type { RehearsalAssetCatalog } from "@rehearsal/shared/contracts/rehearsal-asset";
import type { ScenarioDraft } from "@rehearsal/shared/contracts/scenario";
import { createStore } from "zustand/vanilla";
import {
	AVATAR_SCENE_FRAMING,
	type AvatarSceneFraming,
} from "@/components/avatar/avatar-scene-framing";
import {
	narrowRehearsalApiDomainFailure,
	type RehearsalApiFailure,
	type RehearsalApiResult,
} from "@/lib/api-client";
import {
	applyInstructorRoomDraftCommand,
	buildInstructorRoomStakeholderGenerationRequest,
	convertInstructorRoomDraftToScenarioDraft,
	createInstructorRoomDraftEditorState,
	createInstructorRoomDraftFromScenarioDraft,
	findInstructorRoomDraftIssues,
	findInstructorRoomStakeholderGenerationInputGap,
	INSTRUCTOR_ROOM_DRAFT_COMMAND,
	INSTRUCTOR_ROOM_DRAFT_STEP,
	type InstructorRoomDraftCommand,
	type InstructorRoomDraftEditorState,
	type InstructorRoomDraftIssue,
	type InstructorRoomDraftStep,
} from "@/lib/instructor-room-draft";
import {
	clearStoredInstructorRoomDraft,
	readStoredInstructorRoomDraft,
	writeStoredInstructorRoomDraft,
} from "@/lib/instructor-room-draft-storage";

/**
 * Everything the Room authoring wizard remembers: the draft being edited, where
 * the wizard is, the save request, and the avatar-picker and preview choices.
 * One store per open Room (see `InstructorRoomAuthoringProvider`), so a
 * different Room never inherits another's draft or an in-flight generation.
 *
 * The draft's own rules stay in `instructor-room-draft.ts`; the store only
 * sequences them with navigation, requests and persistence.
 */

export const INSTRUCTOR_ROOM_AVATAR_GENDER_FILTER = {
	ALL: "all",
	FEMALE: "female",
	MALE: "male",
} as const;
export type InstructorRoomAvatarGenderFilter =
	(typeof INSTRUCTOR_ROOM_AVATAR_GENDER_FILTER)[keyof typeof INSTRUCTOR_ROOM_AVATAR_GENDER_FILTER];

export const INSTRUCTOR_ROOM_SAVE_STATUS = {
	IDLE: "idle",
	SAVING: "saving",
	FAILED: "failed",
} as const;

type InstructorRoomSaveState =
	| {
			status:
				| typeof INSTRUCTOR_ROOM_SAVE_STATUS.IDLE
				| typeof INSTRUCTOR_ROOM_SAVE_STATUS.SAVING;
	  }
	| {
			status: typeof INSTRUCTOR_ROOM_SAVE_STATUS.FAILED;
			message: string;
	  };

const INSTRUCTOR_ROOM_SAVE_FAILURE_MESSAGE =
	"Não foi possível salvar o rascunho. Revise os campos e tente novamente.";
const INSTRUCTOR_ROOM_GENERATION_FAILURE_MESSAGE =
	"Não foi possível gerar o stakeholder agora.";

const LAST_INSTRUCTOR_ROOM_DRAFT_STEP = INSTRUCTOR_ROOM_DRAFT_STEP.REVIEW;

export type InstructorRoomAuthoringState = {
	editor: InstructorRoomDraftEditorState;
	step: InstructorRoomDraftStep;
	/** Steps the Instructor has opened; only these may show a problem marker. */
	visitedSteps: readonly InstructorRoomDraftStep[];
	/** The problem that stopped the last attempt to leave or save a step. */
	stepNotice: InstructorRoomDraftIssue | null;
	save: InstructorRoomSaveState;
	/** The draft differs from what was opened or last saved. */
	dirty: boolean;
	/** The draft came from this browser's copy, not from the server or a blank. */
	restoredFromLocalDraft: boolean;
	generationRequestId: number;
	avatarGenderFilter: InstructorRoomAvatarGenderFilter;
	avatarSearch: string;
	previewFraming: AvatarSceneFraming;
};

export type InstructorRoomAuthoringActions = {
	applyDraftCommand: (command: InstructorRoomDraftCommand) => void;
	goToStep: (step: InstructorRoomDraftStep) => void;
	advanceStep: () => void;
	retreatStep: () => void;
	generateStakeholderDraft: () => Promise<void>;
	saveDraft: () => Promise<void>;
	discardLocalDraft: () => void;
	setAvatarGenderFilter: (filter: InstructorRoomAvatarGenderFilter) => void;
	setAvatarSearch: (search: string) => void;
	clearAvatarFilters: () => void;
	setPreviewFraming: (framing: AvatarSceneFraming) => void;
};

export type InstructorRoomAuthoringStore = InstructorRoomAuthoringState &
	InstructorRoomAuthoringActions;

export type InstructorRoomAuthoringDependencies = {
	generateStakeholderDraft: (
		request: StakeholderPromptAuthoringRequest,
	) => Promise<RehearsalApiResult<StakeholderPromptAuthoringResult>>;
	/** Persists the converted draft and leaves the page; a throw is shown as the save failure. */
	saveScenarioDraft: (draft: ScenarioDraft) => Promise<void>;
};

export type InstructorRoomAuthoringLocalCopy = {
	storage: Storage | null;
	key: string;
	assets: RehearsalAssetCatalog;
};

/** A step is reachable once every earlier step is free of problems. */
export function isInstructorRoomStepReachable(
	editor: InstructorRoomDraftEditorState,
	step: InstructorRoomDraftStep,
) {
	return !findInstructorRoomDraftIssues(editor.draft).some(
		(issue) => issue.step < step,
	);
}

function describeStakeholderGenerationFailure(failure: RehearsalApiFailure) {
	const authoringFailure = narrowRehearsalApiDomainFailure(
		failure,
		StakeholderPromptAuthoringHttpErrorResponseSchema,
	);
	if (
		authoringFailure?.code ===
		STAKEHOLDER_PROMPT_AUTHORING_HTTP_ERROR_CODE.PROVIDER_UNAVAILABLE
	) {
		return "A geração com IA não está configurada. Você ainda pode preencher o rascunho manualmente.";
	}
	return failure.message || INSTRUCTOR_ROOM_GENERATION_FAILURE_MESSAGE;
}

function createLocalId() {
	return crypto.randomUUID();
}

export function createInstructorRoomAuthoringStore({
	initialDraft,
	localCopy,
	dependencies,
}: {
	initialDraft: ScenarioDraft;
	/** Set for a new Room only; see `instructor-room-draft-storage.ts`. */
	localCopy: InstructorRoomAuthoringLocalCopy | null;
	dependencies: InstructorRoomAuthoringDependencies;
}) {
	const openedDraft = createInstructorRoomDraftFromScenarioDraft(
		initialDraft,
		createLocalId,
	);
	const storedDraft = localCopy
		? readStoredInstructorRoomDraft(
				localCopy.storage,
				localCopy.key,
				localCopy.assets,
				openedDraft,
			)
		: null;
	const baselineSnapshot = JSON.stringify(openedDraft);
	const startingDraft = storedDraft ?? openedDraft;
	const startsRestored =
		storedDraft !== null && JSON.stringify(storedDraft) !== baselineSnapshot;

	const store = createStore<InstructorRoomAuthoringStore>()((set, get) => ({
		editor: createInstructorRoomDraftEditorState(
			startsRestored ? startingDraft : openedDraft,
		),
		step: INSTRUCTOR_ROOM_DRAFT_STEP.DETAILS,
		visitedSteps: [INSTRUCTOR_ROOM_DRAFT_STEP.DETAILS],
		stepNotice: null,
		save: { status: INSTRUCTOR_ROOM_SAVE_STATUS.IDLE },
		dirty: startsRestored,
		restoredFromLocalDraft: startsRestored,
		generationRequestId: 0,
		avatarGenderFilter: INSTRUCTOR_ROOM_AVATAR_GENDER_FILTER.ALL,
		avatarSearch: "",
		previewFraming: AVATAR_SCENE_FRAMING.STUDENT_VIEW,

		applyDraftCommand: (command) =>
			set((state) => {
				const editor = applyInstructorRoomDraftCommand(state.editor, command);
				if (editor === state.editor) return state;
				return {
					editor,
					dirty:
						editor.draft === state.editor.draft
							? state.dirty
							: JSON.stringify(editor.draft) !== baselineSnapshot,
					// An edit may resolve the problem the notice names.
					stepNotice: null,
				};
			}),

		goToStep: (step) => {
			const state = get();
			if (
				step === state.step ||
				(step > state.step &&
					!isInstructorRoomStepReachable(state.editor, step))
			)
				return;
			set({
				step,
				stepNotice: null,
				visitedSteps: state.visitedSteps.includes(step)
					? state.visitedSteps
					: [...state.visitedSteps, step],
			});
		},

		advanceStep: () => {
			const state = get();
			if (state.step >= LAST_INSTRUCTOR_ROOM_DRAFT_STEP) return;
			const issue = findInstructorRoomDraftIssues(state.editor.draft).find(
				(candidate) => candidate.step === state.step,
			);
			if (issue) {
				set({ stepNotice: issue });
				return;
			}
			get().goToStep((state.step + 1) as InstructorRoomDraftStep);
		},

		retreatStep: () => {
			const { step } = get();
			if (step > INSTRUCTOR_ROOM_DRAFT_STEP.DETAILS)
				get().goToStep((step - 1) as InstructorRoomDraftStep);
		},

		generateStakeholderDraft: async () => {
			const requestId = get().generationRequestId + 1;
			set({ generationRequestId: requestId });
			const apply = get().applyDraftCommand;
			apply({
				type: INSTRUCTOR_ROOM_DRAFT_COMMAND.START_STAKEHOLDER_GENERATION,
				requestId,
			});
			const { draft } = get().editor;
			const inputGap = findInstructorRoomStakeholderGenerationInputGap(draft);
			if (inputGap) {
				apply({
					type: INSTRUCTOR_ROOM_DRAFT_COMMAND.FAIL_STAKEHOLDER_GENERATION,
					requestId,
					message: inputGap,
				});
				return;
			}
			try {
				const generated = await dependencies.generateStakeholderDraft(
					buildInstructorRoomStakeholderGenerationRequest(draft),
				);
				apply(
					generated.ok
						? {
								type: INSTRUCTOR_ROOM_DRAFT_COMMAND.COMPLETE_STAKEHOLDER_GENERATION,
								requestId,
								fields: generated.data,
							}
						: {
								type: INSTRUCTOR_ROOM_DRAFT_COMMAND.FAIL_STAKEHOLDER_GENERATION,
								requestId,
								message: describeStakeholderGenerationFailure(
									generated.failure,
								),
							},
				);
			} catch {
				apply({
					type: INSTRUCTOR_ROOM_DRAFT_COMMAND.FAIL_STAKEHOLDER_GENERATION,
					requestId,
					message: INSTRUCTOR_ROOM_GENERATION_FAILURE_MESSAGE,
				});
			}
		},

		saveDraft: async () => {
			if (get().save.status === INSTRUCTOR_ROOM_SAVE_STATUS.SAVING) return;
			// Converting captures this draft once; later edits do not change what is sent.
			const converted = convertInstructorRoomDraftToScenarioDraft(
				get().editor.draft,
			);
			if (!converted.ok) {
				set((state) => ({
					step: converted.step,
					stepNotice: { step: converted.step, message: converted.message },
					visitedSteps: state.visitedSteps.includes(converted.step)
						? state.visitedSteps
						: [...state.visitedSteps, converted.step],
				}));
				return;
			}
			// The save handler leaves the page, so a pending save must not count as
			// unsaved work; a failure marks the draft dirty again.
			set({
				save: { status: INSTRUCTOR_ROOM_SAVE_STATUS.SAVING },
				stepNotice: null,
				dirty: false,
			});
			try {
				await dependencies.saveScenarioDraft(converted.scenarioDraft);
				if (localCopy)
					clearStoredInstructorRoomDraft(localCopy.storage, localCopy.key);
				set({ save: { status: INSTRUCTOR_ROOM_SAVE_STATUS.IDLE } });
			} catch (caught) {
				set({
					dirty: true,
					save: {
						status: INSTRUCTOR_ROOM_SAVE_STATUS.FAILED,
						message:
							caught instanceof Error && caught.message
								? caught.message
								: INSTRUCTOR_ROOM_SAVE_FAILURE_MESSAGE,
					},
				});
			}
		},

		discardLocalDraft: () => {
			if (localCopy)
				clearStoredInstructorRoomDraft(localCopy.storage, localCopy.key);
			set({
				editor: createInstructorRoomDraftEditorState(openedDraft),
				dirty: false,
				restoredFromLocalDraft: false,
				step: INSTRUCTOR_ROOM_DRAFT_STEP.DETAILS,
				visitedSteps: [INSTRUCTOR_ROOM_DRAFT_STEP.DETAILS],
				stepNotice: null,
			});
		},

		setAvatarGenderFilter: (avatarGenderFilter) => set({ avatarGenderFilter }),
		setAvatarSearch: (avatarSearch) => set({ avatarSearch }),
		clearAvatarFilters: () =>
			set({
				avatarGenderFilter: INSTRUCTOR_ROOM_AVATAR_GENDER_FILTER.ALL,
				avatarSearch: "",
			}),
		setPreviewFraming: (previewFraming) => set({ previewFraming }),
	}));

	if (localCopy) {
		// Keep the browser's copy of an unsaved draft current; a clean draft keeps none.
		store.subscribe((state, previous) => {
			if (state.editor.draft === previous.editor.draft) return;
			if (state.dirty)
				writeStoredInstructorRoomDraft(
					localCopy.storage,
					localCopy.key,
					state.editor.draft,
				);
			else clearStoredInstructorRoomDraft(localCopy.storage, localCopy.key);
		});
	}

	return store;
}
