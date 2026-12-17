import { STAKEHOLDER_CONVERSATION_BEHAVIOR_PRESET } from "@rehearsal/shared";
import type { InstructorRoomPromptAuthoringDraft } from "./instructor-room-draft";

type InstructorRoomBehaviorPreset =
	InstructorRoomPromptAuthoringDraft["conversationBehaviorPreset"];

/**
 * The Stakeholder vibes an Instructor chooses from. Each changes how the
 * Stakeholder talks and how hard facts are to draw out, never the facts.
 */
export const INSTRUCTOR_ROOM_BEHAVIOR_PRESET_LABEL = {
	[STAKEHOLDER_CONVERSATION_BEHAVIOR_PRESET.NATURAL_NOVICE]: {
		title: "Animado e falante",
		description:
			"Extrovertido, conta casos e se empolga; os fatos ainda dependem das perguntas certas.",
	},
	[STAKEHOLDER_CONVERSATION_BEHAVIOR_PRESET.RESERVED_NOVICE]: {
		title: "Sério e direto",
		description:
			"Respostas curtas e precisas, sem conversa fiada; pergunta vaga recebe pouco.",
	},
	[STAKEHOLDER_CONVERSATION_BEHAVIOR_PRESET.SKEPTICAL_NOVICE]: {
		title: "Desconfiado",
		description:
			"Já se frustrou antes; ironiza, questiona suposições e soluções precoces.",
	},
} as const satisfies Record<
	InstructorRoomBehaviorPreset,
	{ title: string; description: string }
>;

/** The order the vibes are offered in: most open first. */
export const INSTRUCTOR_ROOM_BEHAVIOR_PRESETS = Object.values(
	STAKEHOLDER_CONVERSATION_BEHAVIOR_PRESET,
);
