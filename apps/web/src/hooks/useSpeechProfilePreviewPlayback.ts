import { useCallback, useEffect, useRef, useState } from "react";
import { synthesizeSpeechProfilePreview } from "@/api/scenarios";
import { createAudioContext } from "@/lib/browser-audio";
import {
	createAvatarLipsyncDriver,
	frequencySourceFromAnalyser,
} from "@/lib/lipsync";
import {
	clipSpeechProfilePreviewText,
	describeSpeechProfilePreviewFailure,
	SPEECH_PROFILE_PREVIEW_PLAYBACK_STATUS,
	type SpeechProfilePreviewPlayback,
	type SpeechProfilePreviewSample,
} from "@/lib/speech-profile-preview";

/** The pieces of one playing sample that stopping must release. */
type SpeechProfilePreviewAudio = {
	abort: AbortController;
	element: HTMLAudioElement | null;
	source: MediaElementAudioSourceNode | null;
	objectUrl: string | null;
};

/**
 * Plays authoring voice samples and lip-syncs the preview avatar to them.
 *
 * It owns a private AudioContext and lipsync driver, so a preview never
 * shares audio or mouth movement with a Student's practice scene. One sample
 * plays at a time: starting another, or leaving the page, stops the current
 * one and cancels its download.
 */
export function useSpeechProfilePreviewPlayback() {
	const [playback, setPlayback] = useState<SpeechProfilePreviewPlayback>({
		status: SPEECH_PROFILE_PREVIEW_PLAYBACK_STATUS.IDLE,
	});
	const [lipsyncDriver] = useState(createAvatarLipsyncDriver);
	const audioContextRef = useRef<AudioContext | null>(null);
	const currentAudioRef = useRef<SpeechProfilePreviewAudio | null>(null);

	const releaseCurrentAudio = useCallback(() => {
		const current = currentAudioRef.current;
		currentAudioRef.current = null;
		if (!current) return;
		current.abort.abort();
		if (current.element) {
			current.element.onended = null;
			current.element.onerror = null;
			current.element.pause();
		}
		current.source?.disconnect();
		if (current.objectUrl) URL.revokeObjectURL(current.objectUrl);
		lipsyncDriver.disconnectFrequencySource();
	}, [lipsyncDriver]);

	const stopSpeechProfilePreview = useCallback(() => {
		releaseCurrentAudio();
		setPlayback({ status: SPEECH_PROFILE_PREVIEW_PLAYBACK_STATUS.IDLE });
	}, [releaseCurrentAudio]);

	const playSpeechProfilePreview = useCallback(
		(
			speechProfileId: string,
			sample: SpeechProfilePreviewSample,
			text?: string,
		) => {
			releaseCurrentAudio();
			const current: SpeechProfilePreviewAudio = {
				abort: new AbortController(),
				element: null,
				source: null,
				objectUrl: null,
			};
			currentAudioRef.current = current;
			const isCurrent = () => currentAudioRef.current === current;
			const fail = (message: string) => {
				if (!isCurrent()) return;
				releaseCurrentAudio();
				setPlayback({
					status: SPEECH_PROFILE_PREVIEW_PLAYBACK_STATUS.FAILED,
					speechProfileId,
					sample,
					message,
				});
			};
			setPlayback({
				status: SPEECH_PROFILE_PREVIEW_PLAYBACK_STATUS.LOADING,
				speechProfileId,
				sample,
			});

			// Created and resumed inside the click, before the download, so the
			// autoplay policy accepts the sample whenever it arrives.
			let audioContext: AudioContext;
			try {
				audioContext = audioContextRef.current ?? createAudioContext();
			} catch {
				fail("Este navegador não consegue reproduzir a prévia de voz.");
				return;
			}
			audioContextRef.current = audioContext;
			void audioContext.resume();

			const clippedText = text ? clipSpeechProfilePreviewText(text) : "";
			void (async () => {
				let result: Awaited<ReturnType<typeof synthesizeSpeechProfilePreview>>;
				try {
					result = await synthesizeSpeechProfilePreview(
						speechProfileId,
						clippedText ? { text: clippedText } : {},
						current.abort.signal,
					);
				} catch {
					// Aborted because another sample started or the page left.
					return;
				}
				if (!isCurrent()) return;
				if (!result.ok) {
					fail(describeSpeechProfilePreviewFailure(result.failure));
					return;
				}

				current.objectUrl = URL.createObjectURL(result.data);
				const element = new Audio(current.objectUrl);
				current.element = element;
				const analyser = audioContext.createAnalyser();
				analyser.fftSize = 2048;
				current.source = audioContext.createMediaElementSource(element);
				current.source.connect(analyser);
				analyser.connect(audioContext.destination);
				lipsyncDriver.connectFrequencySource(
					frequencySourceFromAnalyser(analyser),
				);
				element.onended = () => {
					if (isCurrent()) stopSpeechProfilePreview();
				};
				element.onerror = () =>
					fail("Não foi possível reproduzir a prévia de voz.");
				try {
					await element.play();
				} catch {
					fail("O navegador bloqueou o áudio. Clique novamente para ouvir.");
					return;
				}
				if (!isCurrent()) return;
				setPlayback({
					status: SPEECH_PROFILE_PREVIEW_PLAYBACK_STATUS.PLAYING,
					speechProfileId,
					sample,
				});
			})();
		},
		[lipsyncDriver, releaseCurrentAudio, stopSpeechProfilePreview],
	);

	useEffect(
		() => () => {
			releaseCurrentAudio();
			void audioContextRef.current?.close();
			audioContextRef.current = null;
		},
		[releaseCurrentAudio],
	);

	return {
		playback,
		lipsyncDriver,
		playSpeechProfilePreview,
		stopSpeechProfilePreview,
	};
}
