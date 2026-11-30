import {
	SPEECH_PROFILE_PREVIEW_TEXT_MAX_LENGTH,
	type SpeechProfile,
} from "@rehearsal/shared/contracts/rehearsal-asset";
import { StatusCodes } from "http-status-codes";
import {
	REHEARSAL_API_FAILURE_KIND,
	type RehearsalApiFailure,
} from "@/lib/api-client";

/** What an Instructor asks a voice to say while authoring a Room. */
export const SPEECH_PROFILE_PREVIEW_SAMPLE = {
	/** The profile's own sentence in its language. */
	VOICE_SAMPLE: "voice-sample",
	/** The Room's authored First Message, as a Student will first hear it. */
	FIRST_MESSAGE: "first-message",
} as const;

export type SpeechProfilePreviewSample =
	(typeof SPEECH_PROFILE_PREVIEW_SAMPLE)[keyof typeof SPEECH_PROFILE_PREVIEW_SAMPLE];

export const SPEECH_PROFILE_PREVIEW_PLAYBACK_STATUS = {
	IDLE: "idle",
	LOADING: "loading",
	PLAYING: "playing",
	FAILED: "failed",
} as const;

export type SpeechProfilePreviewPlayback =
	| { status: typeof SPEECH_PROFILE_PREVIEW_PLAYBACK_STATUS.IDLE }
	| {
			status:
				| typeof SPEECH_PROFILE_PREVIEW_PLAYBACK_STATUS.LOADING
				| typeof SPEECH_PROFILE_PREVIEW_PLAYBACK_STATUS.PLAYING;
			speechProfileId: string;
			sample: SpeechProfilePreviewSample;
	  }
	| {
			status: typeof SPEECH_PROFILE_PREVIEW_PLAYBACK_STATUS.FAILED;
			speechProfileId: string;
			sample: SpeechProfilePreviewSample;
			message: string;
	  };

/** True while this exact sample is loading or playing. */
export function isSpeechProfilePreviewSampleActive(
	playback: SpeechProfilePreviewPlayback,
	speechProfileId: string,
	sample: SpeechProfilePreviewSample,
): boolean {
	return (
		(playback.status === SPEECH_PROFILE_PREVIEW_PLAYBACK_STATUS.LOADING ||
			playback.status === SPEECH_PROFILE_PREVIEW_PLAYBACK_STATUS.PLAYING) &&
		playback.speechProfileId === speechProfileId &&
		playback.sample === sample
	);
}

/**
 * Fits a long First Message to the preview limit, ending on the last whole
 * sentence, or else the last whole word, so the voice never stops mid-word.
 */
export function clipSpeechProfilePreviewText(text: string): string {
	const trimmed = text.trim().replace(/\s+/g, " ");
	if (trimmed.length <= SPEECH_PROFILE_PREVIEW_TEXT_MAX_LENGTH) return trimmed;
	const window = trimmed.slice(0, SPEECH_PROFILE_PREVIEW_TEXT_MAX_LENGTH);
	const sentenceEnd = Math.max(
		window.lastIndexOf(". "),
		window.lastIndexOf("! "),
		window.lastIndexOf("? "),
	);
	if (sentenceEnd > 0) return window.slice(0, sentenceEnd + 1);
	const wordEnd = window.lastIndexOf(" ");
	return wordEnd > 0 ? `${window.slice(0, wordEnd)}…` : window;
}

export function describeSpeechProfilePreviewFailure(
	failure: RehearsalApiFailure,
): string {
	if (
		failure.kind === REHEARSAL_API_FAILURE_KIND.HTTP &&
		failure.status === StatusCodes.SERVICE_UNAVAILABLE
	) {
		return "A prévia de voz não está configurada neste servidor.";
	}
	return "Não foi possível gerar a prévia de voz. Tente novamente.";
}

const SPEECH_PROFILE_LANGUAGE_LABEL = new Map([
	["pt-BR", "Português (Brasil)"],
	["en-US", "English (United States)"],
]);

const SPEECH_PROFILE_GENDER_LABEL = {
	male: "Voz masculina",
	female: "Voz feminina",
	neutral: "Voz neutra",
} as const satisfies Record<SpeechProfile["gender"], string>;

/** The language an Instructor reads for a profile's locale. */
export function describeSpeechProfileLanguage(locale: string): string {
	return SPEECH_PROFILE_LANGUAGE_LABEL.get(locale) ?? locale;
}

export function describeSpeechProfileGender(
	gender: SpeechProfile["gender"],
): string {
	return SPEECH_PROFILE_GENDER_LABEL[gender];
}
