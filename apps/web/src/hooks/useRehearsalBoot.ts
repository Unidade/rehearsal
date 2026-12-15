import { useMemo } from "react";
import { useAudioStore } from "@/stores/audio-store";
import { useAvatarStore } from "@/stores/avatar-store";
import { useChatStore } from "@/stores/chat-store";
import {
	LIVE_AGENT_FAILURE_CODE,
	type LiveAgentFailureCode,
} from "@rehearsal/shared";
import {
	selectBootPhase,
	type RehearsalBootPhase,
} from "./rehearsal-boot-machine";

export type { RehearsalBootPhase } from "./rehearsal-boot-machine";

export interface RehearsalBootState {
	phase: RehearsalBootPhase;
	/** Audio capture and the Realtime connection may run. */
	isAudioEnabled: boolean;
	/**
	 * The boot overlay should cover the stage — true only while there is nothing
	 * on stage worth seeing. Once the scene is up, the waits are communicated by
	 * the voice dock instead, so the Simulated Stakeholder can greet the Student
	 * on a visible stage.
	 */
	isOverlayVisible: boolean;
	/** The Student may not speak yet; the dock says why through `title`. */
	isMicLocked: boolean;
	/**
	 * Whether the Instructor allowed voice in this Room. Every microphone
	 * affordance — the device check, the dock, the published track — is gated on
	 * this, so a text-only Room never asks for a permission it cannot use.
	 */
	isVoiceEnabled: boolean;
	/** Copy for the overlay, in the phase's own voice. */
	title: string;
	description: string;
	/** Set when the phase is recoverable by a user action. */
	error: string | null;
}

const PHASE_COPY = {
	bootstrapping: {
		title: "Preparando a Rehearsal…",
		description: "Carregando a Sala e o histórico da conversa.",
	},
	"loading-assets": {
		title: "Carregando cenário…",
		description: "Baixando o avatar do Stakeholder Simulado e o ambiente.",
	},
	"starting-session": {
		title: "Iniciando a Rehearsal…",
		description:
			"Registrando o início da conversa agora que o cenário está pronto.",
	},
	"session-error": {
		title: "Não foi possível iniciar a Rehearsal",
		description:
			"Não foi possível confirmar o início. Consulte o estado atualizado e tente novamente.",
	},
	"awaiting-gesture": {
		title: "Toque para entrar na conversa",
		description:
			"O navegador exige uma interação antes de liberar o áudio e o microfone que você já testou.",
	},
	connecting: {
		title: "Conectando…",
		description: "Abrindo o canal de voz com o Stakeholder Simulado.",
	},
	live: { title: "", description: "" },
	interrupted: {
		title: "Reconectando…",
		description: "A conexão de voz caiu. Retomando de onde você parou.",
	},
	"conversation-closed": {
		title: "Conversa encerrada",
		description:
			"O tempo de conversa terminou. Registre suas respostas em Atividades e finalize a Rehearsal.",
	},
	"asset-error": {
		title: "Não foi possível carregar o cenário",
		description: "Verifique sua conexão e tente novamente.",
	},
	"audio-error": {
		title: "Áudio indisponível",
		description: "Permita o acesso ao microfone e tente novamente.",
	},
	"read-only": { title: "", description: "" },
} satisfies Record<RehearsalBootPhase, { title: string; description: string }>;

/**
 * Text-only Rooms still need the first gesture — browsers gate *playback* on it
 * too — but the microphone is never part of the story, so the phases that speak
 * about it get their own wording.
 */
const TEXT_ONLY_PHASE_COPY = {
	"awaiting-gesture": {
		title: "Toque para começar",
		description:
			"O navegador exige uma interação antes de liberar o áudio da conversa.",
	},
	"audio-error": {
		title: "Áudio indisponível",
		description: "Não foi possível iniciar o áudio da conversa. Tente de novo.",
	},
} satisfies Partial<
	Record<RehearsalBootPhase, { title: string; description: string }>
>;

/** The phase's copy, in the voice or the text-only voice of the Room. */
function selectPhaseCopy(phase: RehearsalBootPhase, isVoiceEnabled: boolean) {
	if (!isVoiceEnabled && phase in TEXT_ONLY_PHASE_COPY) {
		return TEXT_ONLY_PHASE_COPY[phase as keyof typeof TEXT_ONLY_PHASE_COPY];
	}
	return PHASE_COPY[phase];
}

/**
 * Drives the boot machine and applies its two side effects: audio enablement
 * and the greeting gate. Read-only Rehearsals never leave `read-only`, so
 * audio stays fully disabled for Completed Rehearsals and Archived Rooms.
 */
export function useRehearsalBoot(
	isVoiceEnabled: boolean,
	sessionStartError: string | null = null,
	isSessionStartRequested = false,
): RehearsalBootState {
	const readOnlyReason = useChatStore((s) => s.readOnlyReason);
	const isWorkspaceReady = useChatStore((s) => s.isWorkspaceReady);
	const isAudioLocked = useChatStore((s) => s.isAudioLocked);
	const assetError = useAvatarStore((s) => s.assetError);
	const isAvatarReady = useAvatarStore((s) => s.isAvatarReady);
	const isAudioPlayerReady = useAudioStore((s) => s.isAudioPlayerReady);
	const hasUserInteracted = useAudioStore((s) => s.hasUserInteracted);
	const liveAgentConnection = useAudioStore((s) => s.liveAgentConnection);

	const phase = selectBootPhase({
		readOnlyReason,
		isWorkspaceReady,
		isAudioLocked,
		isSessionStartRequested,
		sessionStartError,
		assetError,
		isAvatarReady,
		isAudioPlayerReady,
		hasUserInteracted,
		liveAgentConnection,
	});

	const copy = selectPhaseCopy(phase, isVoiceEnabled);
	const error =
		phase === "asset-error"
			? assetError
			: phase === "session-error"
				? sessionStartError
				: phase === "audio-error" && liveAgentConnection.status === "failed"
					? describeLiveAgentFailure(liveAgentConnection.failure.code)
					: null;

	// One object per distinct state, so `memo` consumers such as the stage
	// skip renders of their parent that change nothing here.
	return useMemo(
		() => ({
			phase,
			// Capture and transport start once the assets are on screen; the mic hook
			// still waits for the gesture internally before touching getUserMedia.
			isAudioEnabled:
				phase === "awaiting-gesture" ||
				phase === "connecting" ||
				phase === "live" ||
				phase === "interrupted" ||
				phase === "audio-error",
			// Only the phases with an empty stage justify covering it. From
			// `awaiting-gesture` on, the avatar is loaded and greeting, so the wait is
			// reported inline by the dock and the interaction stays colocated with the
			// control it unlocks.
			isOverlayVisible:
				phase === "bootstrapping" ||
				phase === "loading-assets" ||
				phase === "starting-session" ||
				phase === "session-error" ||
				phase === "asset-error",
			isMicLocked: !isVoiceEnabled || phase !== "live",
			isVoiceEnabled,
			title: copy.title,
			description: copy.description,
			error,
		}),
		[phase, isVoiceEnabled, copy.title, copy.description, error],
	);
}

function describeLiveAgentFailure(code: LiveAgentFailureCode): string {
	switch (code) {
		case LIVE_AGENT_FAILURE_CODE.PROVIDER_CREDITS_EXHAUSTED:
			return "Os créditos do provedor de voz acabaram. Avise o responsável pela Rehearsal.";
		case LIVE_AGENT_FAILURE_CODE.PROVIDER_CONFIGURATION_INVALID:
			return "O provedor de voz está com credenciais inválidas.";
		case LIVE_AGENT_FAILURE_CODE.SERVICE_UNAVAILABLE:
			return "O serviço de voz não está disponível neste ambiente.";
		case LIVE_AGENT_FAILURE_CODE.CONNECTION_LOST:
			return "A conexão de voz foi perdida. Tente novamente.";
		case LIVE_AGENT_FAILURE_CODE.MICROPHONE_UNAVAILABLE:
			return "Verifique a conexão e a permissão do microfone no navegador e tente novamente.";
		case LIVE_AGENT_FAILURE_CODE.CONNECTION_FAILED:
			return "Não foi possível abrir a conexão de voz.";
		case LIVE_AGENT_FAILURE_CODE.PROVIDER_UNAVAILABLE:
			return "O provedor de voz está indisponível no momento.";
		case LIVE_AGENT_FAILURE_CODE.STARTUP_FAILED:
			return "O serviço de voz não conseguiu iniciar. Tente novamente.";
		case LIVE_AGENT_FAILURE_CODE.TRANSCRIPT_PERSISTENCE_FAILED:
			return "A conversa por voz foi interrompida porque uma fala não pôde ser salva. Tente novamente.";
	}
}
