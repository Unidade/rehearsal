import { z } from "zod";

const StakeholderPromptAuthoringTextSchema = z.string().trim().min(1).max(2_000);

/**
 * The Stakeholder's vibe: how they talk and how much effort it takes to draw
 * facts out of them. Every vibe still answers about its own work and keeps
 * the authored facts; only the manner changes. The stored names date from
 * when these were "novice client" presets: natural is now the lively,
 * talkative vibe and reserved the serious, direct one.
 */
export const STAKEHOLDER_CONVERSATION_BEHAVIOR_PRESET = {
	NATURAL_NOVICE: "natural_novice",
	RESERVED_NOVICE: "reserved_novice",
	SKEPTICAL_NOVICE: "skeptical_novice",
} as const;

export const StakeholderPromptAuthoringSpecificationSchema = z.strictObject({
	businessScenario: StakeholderPromptAuthoringTextSchema,
	stakeholderRole: z.string().trim().min(1).max(160),
	interviewGoal: StakeholderPromptAuthoringTextSchema,
	discoverableInformation: StakeholderPromptAuthoringTextSchema,
	additionalBoundaries: z.string().trim().max(1_000).default(""),
	speechProfileId: z.string().trim().min(1),
	conversationBehaviorPreset: z.enum(STAKEHOLDER_CONVERSATION_BEHAVIOR_PRESET),
});

export type StakeholderPromptAuthoringSpecification = z.infer<
	typeof StakeholderPromptAuthoringSpecificationSchema
>;
