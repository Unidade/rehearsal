import { SPEECH_PROFILE_PREVIEW_TEXT_MAX_LENGTH } from "@rehearsal/shared/contracts/rehearsal-asset";
import { describe, expect, test } from "vitest";
import { REHEARSAL_API_FAILURE_KIND } from "@/lib/api-client";
import {
	clipSpeechProfilePreviewText,
	describeSpeechProfilePreviewFailure,
	isSpeechProfilePreviewSampleActive,
	SPEECH_PROFILE_PREVIEW_PLAYBACK_STATUS,
	SPEECH_PROFILE_PREVIEW_SAMPLE,
} from "./speech-profile-preview";

describe("speech profile preview text", () => {
	test("keeps a short First Message, collapsing its whitespace", () => {
		expect(clipSpeechProfilePreviewText("  Olá.\n\nPodemos   começar? ")).toBe(
			"Olá. Podemos começar?",
		);
	});

	test("ends a long First Message on its last whole sentence", () => {
		const sentence = "Precisamos organizar a agenda da clínica. ";
		const clipped = clipSpeechProfilePreviewText(sentence.repeat(20));
		expect(clipped.length).toBeLessThanOrEqual(
			SPEECH_PROFILE_PREVIEW_TEXT_MAX_LENGTH,
		);
		expect(clipped.endsWith("clínica.")).toBe(true);
	});

	test("ends a long text without sentences on a whole word", () => {
		const clipped = clipSpeechProfilePreviewText("palavra ".repeat(100));
		expect(clipped.length).toBeLessThanOrEqual(
			SPEECH_PROFILE_PREVIEW_TEXT_MAX_LENGTH,
		);
		expect(clipped).toMatch(/palavra…$/);
	});
});

describe("speech profile preview playback", () => {
	test("is active only for the sample that is loading or playing", () => {
		const playback = {
			status: SPEECH_PROFILE_PREVIEW_PLAYBACK_STATUS.PLAYING,
			speechProfileId: "male-pt-br",
			sample: SPEECH_PROFILE_PREVIEW_SAMPLE.FIRST_MESSAGE,
		};
		expect(
			isSpeechProfilePreviewSampleActive(
				playback,
				"male-pt-br",
				SPEECH_PROFILE_PREVIEW_SAMPLE.FIRST_MESSAGE,
			),
		).toBe(true);
		expect(
			isSpeechProfilePreviewSampleActive(
				playback,
				"male-pt-br",
				SPEECH_PROFILE_PREVIEW_SAMPLE.VOICE_SAMPLE,
			),
		).toBe(false);
		expect(
			isSpeechProfilePreviewSampleActive(
				{ status: SPEECH_PROFILE_PREVIEW_PLAYBACK_STATUS.IDLE },
				"male-pt-br",
				SPEECH_PROFILE_PREVIEW_SAMPLE.FIRST_MESSAGE,
			),
		).toBe(false);
	});

	test("explains an unconfigured server separately from other failures", () => {
		expect(
			describeSpeechProfilePreviewFailure({
				kind: REHEARSAL_API_FAILURE_KIND.HTTP,
				status: 503,
				httpErrorResponse: null,
				message: "voice preview is not configured",
			}),
		).toMatch(/não está configurada/);
		expect(
			describeSpeechProfilePreviewFailure({
				kind: REHEARSAL_API_FAILURE_KIND.HTTP,
				status: 502,
				httpErrorResponse: null,
				message: "voice preview could not be synthesized",
			}),
		).toMatch(/Tente novamente/);
	});
});
