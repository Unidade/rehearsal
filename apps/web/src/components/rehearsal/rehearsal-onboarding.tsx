import { useId, useState } from "react";
import { Clock, Keyboard, Loader2, Mic, Target } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { RehearsalOnboardingSnapshot } from "@/api/rehearsals";
import { useMicrophoneCheck } from "@/hooks/useMicrophoneCheck";
import { isRehearsalPreparationStartAllowed } from "@/lib/rehearsal-microphone-preview";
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
 * The Ready ceremony, laid out like a meeting lobby: the brief (goals and how
 * the conversation works) beside a ready-to-join panel (time, microphone,
 * Start). The columns stack on narrow screens. None of it consumes conversation
 * time — only Start does.
 *
 * How the Student talks to the Stakeholder is the Instructor's setting on the
 * Room, not a choice made here: a voice Room opens the microphone, a text-only
 * Room never asks for it. The screen explains whichever one the server sent.
 * A voice Room starts only from a live, unmuted microphone preview; the preview
 * hands the device back while Start runs, so the check is hidden then instead
 * of asking for permission again, and it reopens if Start fails.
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
	const briefHeadingId = useId();
	const joinHeadingId = useId();
	const microphoneStatusMessageId = useId();
	const { brief, deviceReadiness, clock } = onboarding;
	const isVoiceEnabled = deviceReadiness.voiceAvailable;
	const microphoneCheck = useMicrophoneCheck(isVoiceEnabled && !isStarting);
	const isStartAllowed = isRehearsalPreparationStartAllowed({
		voiceAvailable: isVoiceEnabled,
		microphonePreviewStatus: microphoneCheck.status,
	});
	const isMicrophoneCheckVisible = isVoiceEnabled && !isStarting;
	const isShortened =
		clock.remainingConversationSeconds < clock.conversationDurationSeconds;
	const stakeholderLabel = brief.stakeholderName || "o stakeholder";

	async function start() {
		if (isStarting || !isStartAllowed) return;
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
		<div className="mx-auto grid min-h-dvh w-full max-w-5xl content-center gap-6 px-4 py-8 sm:px-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:items-center lg:gap-12 lg:py-12">
			<section
				aria-labelledby={briefHeadingId}
				className="space-y-5 rounded-xl bg-card p-5 text-card-foreground ring-1 ring-foreground/10 sm:p-6"
			>
				<header className="space-y-1.5">
					<p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
						Preparação
					</p>
					<h1 id={briefHeadingId} className="text-xl font-semibold sm:text-2xl">
						{brief.roomName}
					</h1>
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
					<div>
						<h2 className="flex items-center gap-2 text-sm font-medium">
							<Target className="size-4" strokeWidth={1.75} aria-hidden />
							Seus objetivos
						</h2>
						<ul className="mt-2 list-disc space-y-1 pl-6 text-sm text-muted-foreground">
							{brief.goals.map((goal) => (
								<li key={goal.activityId}>
									{goal.title}
									{goal.required ? null : " (opcional)"}
								</li>
							))}
						</ul>
					</div>
				) : null}

				<div>
					<h2 className="flex items-center gap-2 text-sm font-medium">
						{isVoiceEnabled ? (
							<Mic className="size-4" strokeWidth={1.75} aria-hidden />
						) : (
							<Keyboard className="size-4" strokeWidth={1.75} aria-hidden />
						)}
						{isVoiceEnabled ? "Conversa por voz" : "Conversa por texto"}
					</h2>
					<ul className="mt-2 list-disc space-y-1 pl-6 text-sm text-muted-foreground">
						{isVoiceEnabled ? (
							<>
								<li>
									Fale normalmente e {stakeholderLabel} responde em voz alta.
									Não precisa segurar nenhum botão.
								</li>
								<li>
									Você pode silenciar o microfone ou escrever na transcrição a
									qualquer momento.
								</li>
							</>
						) : (
							<li>
								Escreva suas falas na transcrição e {stakeholderLabel} responde
								por lá.
							</li>
						)}
						<li>
							Responda às atividades, ao lado da conversa, antes de finalizar.
						</li>
					</ul>
				</div>
			</section>

			<section
				aria-labelledby={joinHeadingId}
				className="flex flex-col gap-4 lg:px-2"
			>
				<h2 id={joinHeadingId} className="text-lg font-semibold">
					Pronto para começar?
				</h2>

				<div className="rounded-lg bg-muted/50 px-4 py-3">
					<div className="flex items-center justify-between gap-3">
						<span className="flex items-center gap-2 text-sm text-muted-foreground">
							<Clock className="size-4" strokeWidth={1.75} aria-hidden />
							Tempo de conversa
						</span>
						<span className="text-lg font-semibold tabular-nums">
							{formatAvailableTime(clock.remainingConversationSeconds)}
						</span>
					</div>
					{isShortened ? (
						<p className="mt-1 text-xs leading-5 text-muted-foreground">
							Menos tempo que o normal: o prazo da sala acaba antes.
						</p>
					) : null}
				</div>

				{isMicrophoneCheckVisible ? (
					<MicrophoneCheckPanel
						check={microphoneCheck}
						statusMessageId={microphoneStatusMessageId}
					/>
				) : null}
				{isVoiceEnabled ? null : (
					<p className="flex items-start gap-2 text-sm text-muted-foreground">
						<Keyboard
							className="mt-0.5 size-4 shrink-0"
							strokeWidth={1.75}
							aria-hidden
						/>
						Sala só por texto: o microfone não será usado nem pedido.
					</p>
				)}

				<div className="flex flex-col gap-2">
					<Button
						type="button"
						size="lg"
						className="w-full justify-center gap-2"
						disabled={isStarting || !isStartAllowed}
						aria-describedby={
							isMicrophoneCheckVisible && !isStartAllowed
								? microphoneStatusMessageId
								: undefined
						}
						onClick={() => void start()}
					>
						{isStarting ? (
							<Loader2 className="size-4 animate-spin" aria-hidden />
						) : null}
						Iniciar prática
					</Button>
					<p
						aria-live="polite"
						className="text-center text-xs leading-5 text-muted-foreground"
					>
						{isStarting
							? "Iniciando a prática…"
							: "O cronômetro só começa quando você clicar em Iniciar."}
					</p>
				</div>

				{error ? (
					<p role="alert" className="text-sm text-destructive">
						{error}
					</p>
				) : null}
			</section>
		</div>
	);
}
