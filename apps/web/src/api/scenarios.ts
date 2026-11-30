import {
	RehearsalAssetCatalogSchema,
	type SpeechProfilePreviewRequest,
} from "@rehearsal/shared/contracts/rehearsal-asset";
import {
	type ScenarioDraft,
	ScenarioDraftSchema,
	ScenarioResultSchema,
} from "@rehearsal/shared/contracts/scenario";
import {
	type StakeholderPromptAuthoringRequest,
	StakeholderPromptAuthoringResultSchema,
} from "@rehearsal/shared/contracts/stakeholder-prompt-authoring";
import {
	requestRehearsalApi,
	requestRehearsalApiMedia,
} from "@/lib/api-client";

const scenarioPath = (roomId: string) =>
	`/api/instructor/scenarios/${encodeURIComponent(roomId)}` as const;

/** Avatars, backgrounds, and speech profiles an Instructor may author with. */
export function getRehearsalAssetCatalog(signal?: AbortSignal) {
	return requestRehearsalApi({
		path: "/api/instructor/rehearsal-assets",
		responseSchema: RehearsalAssetCatalogSchema,
		signal,
	});
}

/** A short MP3 of a Speech Profile's voice speaking the given text or its own sample. */
export function synthesizeSpeechProfilePreview(
	speechProfileId: string,
	request: SpeechProfilePreviewRequest,
	signal?: AbortSignal,
) {
	return requestRehearsalApiMedia({
		method: "POST",
		path: `/api/instructor/speech-profiles/${encodeURIComponent(speechProfileId)}/preview`,
		body: request,
		mediaType: "audio/mpeg",
		signal,
	});
}

export function createScenarioDraft(draft: ScenarioDraft) {
	return requestRehearsalApi({
		method: "POST",
		path: "/api/instructor/scenarios",
		body: draft,
		responseSchema: ScenarioResultSchema,
	});
}

export function getScenarioDraft(roomId: string, signal?: AbortSignal) {
	return requestRehearsalApi({
		path: scenarioPath(roomId),
		responseSchema: ScenarioDraftSchema,
		signal,
	});
}

export function updateScenarioDraft(roomId: string, draft: ScenarioDraft) {
	return requestRehearsalApi({
		method: "PUT",
		path: scenarioPath(roomId),
		body: draft,
		responseSchema: ScenarioResultSchema,
	});
}

export function generateStakeholderPromptAuthoringDraft(
	request: StakeholderPromptAuthoringRequest,
) {
	return requestRehearsalApi({
		method: "POST",
		path: "/api/instructor/stakeholder-prompt-drafts",
		body: request,
		responseSchema: StakeholderPromptAuthoringResultSchema,
	});
}
