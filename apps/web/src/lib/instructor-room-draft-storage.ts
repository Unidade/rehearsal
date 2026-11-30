import {
	ACTIVITY_TYPE,
	STAKEHOLDER_CONVERSATION_BEHAVIOR_PRESET,
} from "@rehearsal/shared";
import type { RehearsalAssetCatalog } from "@rehearsal/shared/contracts/rehearsal-asset";
import { z } from "zod";
import type { InstructorRoomDraft } from "./instructor-room-draft";

/**
 * A new Room's draft kept in this browser, so a closed tab or a crash does not
 * cost the Instructor the case they wrote. Only new Rooms are kept: a saved
 * draft's server copy is the source of truth, and a stale local copy must never
 * silently replace it. Reading never throws: blocked storage, another version,
 * or damaged data all mean "nothing stored".
 */

const INSTRUCTOR_ROOM_DRAFT_STORAGE_VERSION = 1;
export const INSTRUCTOR_ROOM_NEW_DRAFT_STORAGE_KEY =
	"rehearsal:instructor-room-draft:new";

const StoredInstructorRoomDraftSchema = z.object({
	name: z.string(),
	dueAtWallTime: z.string(),
	authoringTimezone: z.string(),
	conversationDurationMinutes: z.string(),
	stakeholder: z.object({
		stakeholderName: z.string(),
		stakeholderDescription: z.string(),
		firstMessage: z.string(),
		systemPrompt: z.string(),
		avatarAssetVersionId: z.string(),
		backgroundAssetVersionId: z.string(),
		speechProfileId: z.string(),
		voiceEnabled: z.boolean(),
		automaticFeedbackVisible: z.boolean(),
	}),
	promptAuthoring: z.object({
		businessScenario: z.string(),
		stakeholderRole: z.string(),
		interviewGoal: z.string(),
		discoverableInformation: z.string(),
		additionalBoundaries: z.string(),
		conversationBehaviorPreset: z.enum(
			STAKEHOLDER_CONVERSATION_BEHAVIOR_PRESET,
		),
	}),
	generatedSpeechProfileId: z.string().nullable(),
	activities: z.array(
		z.object({
			id: z.string(),
			type: z.enum(ACTIVITY_TYPE),
			required: z.boolean(),
			title: z.string(),
			prompt: z.string(),
			options: z.array(z.object({ id: z.string(), label: z.string() })),
			correctOptionId: z.string().nullable(),
			gradingFeedback: z
				.object({
					correct: z.string().optional(),
					incorrect: z.string().optional(),
				})
				.optional(),
		}),
	),
});

const StoredInstructorRoomDraftEnvelopeSchema = z.object({
	version: z.literal(INSTRUCTOR_ROOM_DRAFT_STORAGE_VERSION),
	draft: StoredInstructorRoomDraftSchema,
});

/** An asset the catalog no longer offers falls back to the fallback draft's. */
function repairInstructorRoomDraftAssets(
	draft: InstructorRoomDraft,
	assets: RehearsalAssetCatalog,
	fallback: InstructorRoomDraft,
): InstructorRoomDraft {
	const stakeholder = draft.stakeholder;
	const speechProfileId = assets.speechProfiles.some(
		(profile) => profile.id === stakeholder.speechProfileId,
	)
		? stakeholder.speechProfileId
		: fallback.stakeholder.speechProfileId;
	return {
		...draft,
		stakeholder: {
			...stakeholder,
			speechProfileId,
			avatarAssetVersionId: assets.avatars.some(
				(avatar) => avatar.id === stakeholder.avatarAssetVersionId,
			)
				? stakeholder.avatarAssetVersionId
				: fallback.stakeholder.avatarAssetVersionId,
			backgroundAssetVersionId: assets.backgrounds.some(
				(background) => background.id === stakeholder.backgroundAssetVersionId,
			)
				? stakeholder.backgroundAssetVersionId
				: fallback.stakeholder.backgroundAssetVersionId,
		},
		// Text generated for a voice that is gone no longer matches any voice.
		generatedSpeechProfileId:
			speechProfileId === stakeholder.speechProfileId
				? draft.generatedSpeechProfileId
				: null,
	};
}

export function readStoredInstructorRoomDraft(
	storage: Storage | null,
	key: string,
	assets: RehearsalAssetCatalog,
	fallback: InstructorRoomDraft,
): InstructorRoomDraft | null {
	if (!storage) return null;
	try {
		const raw = storage.getItem(key);
		if (raw === null) return null;
		const parsed = StoredInstructorRoomDraftEnvelopeSchema.safeParse(
			JSON.parse(raw),
		);
		return parsed.success
			? repairInstructorRoomDraftAssets(parsed.data.draft, assets, fallback)
			: null;
	} catch {
		return null;
	}
}

export function writeStoredInstructorRoomDraft(
	storage: Storage | null,
	key: string,
	draft: InstructorRoomDraft,
) {
	try {
		storage?.setItem(
			key,
			JSON.stringify({
				version: INSTRUCTOR_ROOM_DRAFT_STORAGE_VERSION,
				draft,
			}),
		);
	} catch {
		// Quota or blocked storage: authoring continues without a local copy.
	}
}

export function clearStoredInstructorRoomDraft(
	storage: Storage | null,
	key: string,
) {
	try {
		storage?.removeItem(key);
	} catch {
		// Nothing to clear when storage is unavailable.
	}
}
