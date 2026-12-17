import { z } from "zod";
import { StakeholderPromptAuthoringSpecificationSchema } from "../types/stakeholder-prompt-authoring.js";
import { defineDomainHttpErrorResponseSchema } from "./http-error.js";

export const StakeholderPromptAuthoringRequestSchema =
	StakeholderPromptAuthoringSpecificationSchema.extend({
	existingDraft: z
		.object({
			stakeholderName: z.string().trim().max(160).default(""),
			stakeholderDescription: z.string().trim().max(500).default(""),
			firstMessage: z.string().trim().max(1_000).default(""),
			systemPrompt: z.string().trim().max(12_000).default(""),
		})
		.strict()
		.optional(),
	}).strict();

export const StakeholderPromptAuthoringResultSchema = z.object({
	stakeholderName: z.string().trim().min(1).max(160),
	stakeholderDescription: z.string().trim().min(1).max(500),
	firstMessage: z.string().trim().min(1).max(1_000),
	systemPrompt: z.string().trim().min(1).max(12_000),
});

export type StakeholderPromptAuthoringRequest = z.infer<
	typeof StakeholderPromptAuthoringRequestSchema
>;
export type StakeholderPromptAuthoringResult = z.infer<
	typeof StakeholderPromptAuthoringResultSchema
>;

export const STAKEHOLDER_PROMPT_AUTHORING_HTTP_ERROR_CODE = {
	PROVIDER_UNAVAILABLE: "STAKEHOLDER_PROMPT_AUTHORING_PROVIDER_UNAVAILABLE",
	GENERATION_FAILED: "STAKEHOLDER_PROMPT_AUTHORING_GENERATION_FAILED",
	INVALID_RESPONSE: "STAKEHOLDER_PROMPT_AUTHORING_INVALID_RESPONSE",
} as const;

export const StakeholderPromptAuthoringHttpErrorResponseSchema = z.discriminatedUnion("code", [
	defineDomainHttpErrorResponseSchema(STAKEHOLDER_PROMPT_AUTHORING_HTTP_ERROR_CODE.PROVIDER_UNAVAILABLE, {}),
	defineDomainHttpErrorResponseSchema(STAKEHOLDER_PROMPT_AUTHORING_HTTP_ERROR_CODE.GENERATION_FAILED, {}),
	defineDomainHttpErrorResponseSchema(STAKEHOLDER_PROMPT_AUTHORING_HTTP_ERROR_CODE.INVALID_RESPONSE, {}),
]);
export type StakeholderPromptAuthoringHttpErrorResponse = z.infer<
	typeof StakeholderPromptAuthoringHttpErrorResponseSchema
>;
