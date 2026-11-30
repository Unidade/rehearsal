import { z } from "zod";

export const RehearsalAssetSchema = z.object({
	id: z.string().min(1),
	label: z.string().min(1),
	path: z.string().startsWith("/assets/"),
});

export const RehearsalAvatarAssetSchema = RehearsalAssetSchema.extend({
	description: z.string().nullable(),
	gender: z.enum(["male", "female", "neutral"]),
	provider: z.string().min(1),
});

/**
 * A voice an Instructor may give a Stakeholder. The provider model and voice
 * ids behind it stay server-side — the browser only ever names a profile.
 */
export const SpeechProfileSchema = z.object({
	id: z.string().min(1),
	label: z.string().min(1),
	gender: z.enum(["male", "female", "neutral"]),
	voiceName: z.string().min(1),
	language: z.string().min(2),
	locale: z.string().min(2),
});

export const RehearsalAssetCatalogSchema = z.object({
	avatars: z.array(RehearsalAvatarAssetSchema).min(1),
	backgrounds: z.array(RehearsalAssetSchema).min(1),
	speechProfiles: z.array(SpeechProfileSchema).min(1),
});

export type RehearsalAsset = z.infer<typeof RehearsalAssetSchema>;
export type SpeechProfile = z.infer<typeof SpeechProfileSchema>;
export type RehearsalAssetCatalog = z.infer<typeof RehearsalAssetCatalogSchema>;

/**
 * The longest text an Instructor may hear a Speech Profile speak while
 * authoring. Long enough for a typical First Message; short enough that one
 * preview stays a few seconds of provider time.
 */
export const SPEECH_PROFILE_PREVIEW_TEXT_MAX_LENGTH = 400;

export const SpeechProfilePreviewPathParametersSchema = z.strictObject({
	speechProfileId: z.string().min(1),
});

/** Without `text`, the profile speaks its own sample sentence in its language. */
export const SpeechProfilePreviewRequestSchema = z.strictObject({
	text: z
		.string()
		.trim()
		.min(1)
		.max(SPEECH_PROFILE_PREVIEW_TEXT_MAX_LENGTH)
		.optional(),
});

export type SpeechProfilePreviewRequest = z.infer<
	typeof SpeechProfilePreviewRequestSchema
>;
