import { ACTIVITY_TYPE } from "@rehearsal/shared";
import { AlertTriangle, ArrowRight, Pencil } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import {
	findInstructorRoomDraftIssues,
	INSTRUCTOR_ROOM_DRAFT_STEP,
	type InstructorRoomDraftStep,
} from "@/lib/instructor-room-draft";
import { describeSpeechProfileLanguage } from "@/lib/speech-profile-preview";
import {
	useInstructorRoomAssets,
	useInstructorRoomAuthoring,
} from "./instructor-room-authoring-context";

function formatDueWallTime(wallTime: string, timeZone: string) {
	const parsed = new Date(wallTime);
	if (Number.isNaN(parsed.getTime())) return "—";
	return `${parsed.toLocaleString("pt-BR", { dateStyle: "long", timeStyle: "short" })} (${timeZone})`;
}

/** Everything the Student will meet, in one place, before the Room is saved. */
export function InstructorRoomReviewStep() {
	const assets = useInstructorRoomAssets();
	const draft = useInstructorRoomAuthoring((state) => state.editor.draft);
	const goToStep = useInstructorRoomAuthoring((state) => state.goToStep);
	const issues = findInstructorRoomDraftIssues(draft);
	const stakeholder = draft.stakeholder;
	const avatar = assets.avatars.find(
		(asset) => asset.id === stakeholder.avatarAssetVersionId,
	);
	const background = assets.backgrounds.find(
		(asset) => asset.id === stakeholder.backgroundAssetVersionId,
	);
	const speechProfile = assets.speechProfiles.find(
		(profile) => profile.id === stakeholder.speechProfileId,
	);

	return (
		<div className="space-y-5">
			{issues.length > 0 ? (
				<div
					role="alert"
					className="rounded-2xl border border-destructive/30 bg-destructive/5 p-4 text-sm"
				>
					<p className="flex items-center gap-2 font-medium text-destructive">
						<AlertTriangle className="size-4" />
						Falta resolver antes de criar a sala
					</p>
					<ul className="mt-2 space-y-1">
						{issues.map((issue) => (
							<li key={`${issue.step}-${issue.message}`}>
								<button
									type="button"
									onClick={() => goToStep(issue.step)}
									className="inline-flex items-center gap-1 text-left text-destructive underline underline-offset-2"
								>
									{issue.message}
									<ArrowRight className="size-3.5 shrink-0" />
								</button>
							</li>
						))}
					</ul>
				</div>
			) : (
				<p className="rounded-2xl border border-border bg-muted/35 px-4 py-3 text-sm text-muted-foreground">
					Tudo pronto. Confira o resumo e crie a sala.
				</p>
			)}

			<ReviewCard
				title="Informações"
				step={INSTRUCTOR_ROOM_DRAFT_STEP.DETAILS}
				onEdit={goToStep}
			>
				<ReviewRow label="Nome">{draft.name || "—"}</ReviewRow>
				<ReviewRow label="Prazo final">
					{formatDueWallTime(draft.dueAtWallTime, draft.authoringTimezone)}
				</ReviewRow>
				<ReviewRow label="Duração da conversa">
					{draft.conversationDurationMinutes} min
				</ReviewRow>
			</ReviewCard>

			<ReviewCard
				title="Aparência"
				step={INSTRUCTOR_ROOM_DRAFT_STEP.APPEARANCE}
				onEdit={goToStep}
			>
				<ReviewRow label="Avatar">{avatar?.label ?? "—"}</ReviewRow>
				<ReviewRow label="Ambiente">{background?.label ?? "—"}</ReviewRow>
				<ReviewRow label="Voz">
					{speechProfile
						? `${speechProfile.voiceName} · ${describeSpeechProfileLanguage(speechProfile.locale)}`
						: "—"}
				</ReviewRow>
				<ReviewRow label="Voz para alunos">
					{stakeholder.voiceEnabled ? "Permitida" : "Somente texto"}
				</ReviewRow>
			</ReviewCard>

			<ReviewCard
				title="Persona"
				step={INSTRUCTOR_ROOM_DRAFT_STEP.PERSONA}
				onEdit={goToStep}
			>
				<ReviewRow label="Nome e papel">
					{stakeholder.stakeholderName || "—"}
				</ReviewRow>
				<ReviewRow label="Primeira mensagem">
					{stakeholder.firstMessage || "—"}
				</ReviewRow>
				<ReviewRow label="Contexto">
					<span className="line-clamp-3">
						{stakeholder.systemPrompt || "—"}
					</span>
				</ReviewRow>
			</ReviewCard>

			<ReviewCard
				title="Atividades"
				step={INSTRUCTOR_ROOM_DRAFT_STEP.ACTIVITIES}
				onEdit={goToStep}
			>
				{draft.activities.length === 0 ? (
					<p className="text-sm text-muted-foreground">
						Nenhuma atividade. A sala funciona só com a conversa.
					</p>
				) : (
					<ol className="space-y-1 text-sm">
						{draft.activities.map((activity, index) => (
							<li key={activity.id} className="flex gap-2">
								<span className="font-mono text-xs text-muted-foreground">
									{index + 1}.
								</span>
								<span>
									{activity.title || "Sem título"}{" "}
									<span className="text-muted-foreground">
										·{" "}
										{activity.type === ACTIVITY_TYPE.SINGLE_CHOICE
											? "escolha única"
											: "texto"}
										{activity.required ? "" : " · opcional"}
									</span>
								</span>
							</li>
						))}
					</ol>
				)}
				<ReviewRow label="Correção automática">
					{stakeholder.automaticFeedbackVisible
						? "Mostrada ao aluno após finalizar"
						: "Oculta do aluno"}
				</ReviewRow>
			</ReviewCard>
		</div>
	);
}

function ReviewCard({
	title,
	step,
	onEdit,
	children,
}: {
	title: string;
	step: InstructorRoomDraftStep;
	onEdit: (step: InstructorRoomDraftStep) => void;
	children: ReactNode;
}) {
	return (
		<section className="overflow-hidden rounded-2xl border border-border">
			<header className="flex items-center justify-between border-b border-border bg-muted/40 px-4 py-2.5">
				<h3 className="text-sm font-semibold">{title}</h3>
				<Button
					type="button"
					variant="ghost"
					size="sm"
					className="rounded-full"
					onClick={() => onEdit(step)}
				>
					<Pencil className="size-3.5" />
					Editar
				</Button>
			</header>
			<div className="space-y-2 p-4">{children}</div>
		</section>
	);
}

function ReviewRow({
	label,
	children,
}: {
	label: string;
	children: ReactNode;
}) {
	return (
		<div className="grid gap-1 text-sm sm:grid-cols-[10rem_minmax(0,1fr)]">
			<span className="text-muted-foreground">{label}</span>
			<div className="min-w-0 break-words">{children}</div>
		</div>
	);
}
