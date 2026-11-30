import { useState } from "react";
import { Keyboard, Loader2, Mic, Target } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { RehearsalOnboardingSnapshot } from "@/api/rehearsals";
import { MicrophoneCheckPanel } from "./microphone-check-panel";

function formatAvailableTime(seconds: number) {
	const minutes = Math.floor(seconds / 60);
	if (minutes >= 60) {
		const hours = Math.floor(minutes / 60);
		return `${hours}h${String(minutes % 60).padStart(2, "0")}`;
	}
	return `${minutes} min`;
}

/**
 * The Ready ceremony: brief, goals, how the conversation will happen, and the
 * time the Student will receive. None of it consumes conversation time — only
 * Start does.
 *
 * How the Student talks to the Stakeholder is the Instructor's setting on the
 * Room, not a choice made here: a voice Room opens the microphone, a text-only
 * Room never asks for it. The screen explains whichever one the server sent.
 */
export function RehearsalOnboarding({
	onboarding,
	onStart,
}: {
	onboarding: RehearsalOnboardingSnapshot;
	onStart: () => Promise<void>;
}) {
	const [isStarting, setIsStarting] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const { brief, deviceReadiness, clock } = onboarding;
	const isVoiceEnabled = deviceReadiness.voiceAvailable;
	const isShortened =
		clock.remainingConversationSeconds < clock.conversationDurationSeconds;

	async function start() {
		setIsStarting(true);
		setError(null);
		try {
			await onStart();
		} catch (caught) {
			setError(
				caught instanceof Error
					? caught.message
					: "Não foi possível iniciar a prática. Tente novamente.",
			);
			setIsStarting(false);
		}
	}

	return (
		<div className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col justify-center gap-8 px-6 py-12">
			<header className="space-y-2">
				<p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
					Preparação
				</p>
				<h1 className="text-2xl font-semibold">{brief.roomName}</h1>
				{brief.stakeholderName ? (
					<p className="text-sm text-muted-foreground">
						Você vai entrevistar{" "}
						<strong className="font-medium text-foreground">
							{brief.stakeholderName}
						</strong>
						{brief.stakeholderDescription
							? ` — ${brief.stakeholderDescription}`
							: null}
					</p>
				) : null}
			</header>

			{brief.goals.length > 0 ? (
				<section className="rounded-lg border border-border p-5">
					<h2 className="flex items-center gap-2 text-sm font-medium">
						<Target className="size-4" strokeWidth={1.75} /> O que você precisa
						entregar
					</h2>
					<ul className="mt-3 space-y-1.5 text-sm text-muted-foreground">
						{brief.goals.map((goal) => (
							<li key={goal.activityId}>
								{goal.title}
								{goal.required ? null : " (opcional)"}
							</li>
						))}
					</ul>
				</section>
			) : null}

			<section className="rounded-lg border border-border p-5">
				<h2 className="flex items-center gap-2 text-sm font-medium">
					{isVoiceEnabled ? (
						<Mic className="size-4" strokeWidth={1.75} />
					) : (
						<Keyboard className="size-4" strokeWidth={1.75} />
					)}
					Como a conversa vai acontecer
				</h2>
				<ul className="mt-3 space-y-1.5 text-sm text-muted-foreground">
					{isVoiceEnabled ? (
						<>
							<li>
								Esta sala é por voz: fale normalmente e o stakeholder responde
								em voz alta. Não há botão para segurar — basta falar.
							</li>
							<li>
								Você pode se silenciar a qualquer momento pelo microfone na base
								da tela, e também escrever pela transcrição ao lado.
							</li>
						</>
					) : (
						<>
							<li>
								Esta sala é apenas por texto: escreva suas falas na transcrição
								e o stakeholder responde por lá.
							</li>
							<li>
								O microfone não é usado nesta sala e nenhuma permissão será
								pedida.
							</li>
						</>
					)}
					<li>
						As atividades ficam ao lado da conversa e podem ser respondidas a
						qualquer momento antes de você finalizar.
					</li>
				</ul>
			</section>

			<section className="grid gap-3 sm:grid-cols-2">
				<div className="rounded-lg border border-border p-4">
					<p className="text-xs text-muted-foreground">Tempo de conversa</p>
					<p className="mt-1 text-lg font-semibold tabular-nums">
						{formatAvailableTime(clock.remainingConversationSeconds)}
					</p>
					{isShortened ? (
						<p className="mt-1 text-xs leading-5 text-muted-foreground">
							Menos que o normal: o prazo da sala termina antes da duração
							completa da conversa.
						</p>
					) : null}
				</div>
				<div className="rounded-lg border border-border p-4">
					<p className="text-xs text-muted-foreground">Cenário</p>
					<p className="mt-1 text-sm">
						{onboarding.assets.avatarModelPath
							? "Sendo carregado em segundo plano"
							: "Sala sem cenário 3D"}
					</p>
				</div>
			</section>

			{isVoiceEnabled ? <MicrophoneCheckPanel release={isStarting} /> : null}

			<div className="flex flex-col gap-2">
				<Button
					type="button"
					size="lg"
					className="justify-center gap-2"
					disabled={isStarting}
					onClick={() => void start()}
				>
					{isStarting ? <Loader2 className="size-4 animate-spin" /> : null}
					Iniciar prática
				</Button>
				<p className="text-xs leading-5 text-muted-foreground">
					O cronômetro começa apenas quando você iniciar. Revisar o briefing,
					carregar o cenário
					{isVoiceEnabled ? " e testar o microfone" : ""} não consomem tempo de
					conversa.
				</p>
			</div>

			{error ? (
				<p role="alert" className="text-sm text-destructive">
					{error}
				</p>
			) : null}
		</div>
	);
}
