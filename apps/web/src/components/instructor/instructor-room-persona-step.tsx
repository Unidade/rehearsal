import { STAKEHOLDER_CONVERSATION_BEHAVIOR_PRESET } from "@rehearsal/shared";
import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
	INSTRUCTOR_ROOM_DRAFT_COMMAND,
	INSTRUCTOR_ROOM_STAKEHOLDER_GENERATION_STATUS,
	type InstructorRoomDraft,
	type InstructorRoomPromptAuthoringDraft,
	isInstructorRoomStakeholderGenerationProposalStale,
} from "@/lib/instructor-room-draft";
import { describeSpeechProfileLanguage } from "@/lib/speech-profile-preview";
import {
	useInstructorRoomAssets,
	useInstructorRoomAuthoring,
} from "./instructor-room-authoring-context";
import { BehaviorPresetButton, Field } from "./instructor-room-draft-fields";
import { InstructorRoomPreviewLayout } from "./instructor-room-preview-layout";

const STAKEHOLDER_BEHAVIOR_PRESET_CHOICES = [
	{
		preset: STAKEHOLDER_CONVERSATION_BEHAVIOR_PRESET.NATURAL_NOVICE,
		title: "Natural e leigo",
		description: "Coopera, hesita e esclarece quando perguntado.",
	},
	{
		preset: STAKEHOLDER_CONVERSATION_BEHAVIOR_PRESET.RESERVED_NOVICE,
		title: "Reservado",
		description: "Revela pouco sem perguntas específicas.",
	},
	{
		preset: STAKEHOLDER_CONVERSATION_BEHAVIOR_PRESET.SKEPTICAL_NOVICE,
		title: "Questionador",
		description: "Contesta suposições e soluções prematuras.",
	},
] as const;

/** Who the Stakeholder is: describe the case, let AI draft it, then review the text. */
export function InstructorRoomPersonaStep() {
	return (
		<InstructorRoomPreviewLayout>
			{() => (
				<>
					<InstructorRoomCaseAuthoring />
					<InstructorRoomStakeholderFields />
				</>
			)}
		</InstructorRoomPreviewLayout>
	);
}

function InstructorRoomCaseAuthoring() {
	const { speechProfiles } = useInstructorRoomAssets();
	const authoring = useInstructorRoomAuthoring(
		(state) => state.editor.draft.promptAuthoring,
	);
	const speechProfileId = useInstructorRoomAuthoring(
		(state) => state.editor.draft.stakeholder.speechProfileId,
	);
	const generation = useInstructorRoomAuthoring(
		(state) => state.editor.stakeholderGeneration,
	);
	const proposal = useInstructorRoomAuthoring(
		(state) => state.editor.stakeholderGenerationProposal,
	);
	const proposalStale = useInstructorRoomAuthoring((state) =>
		isInstructorRoomStakeholderGenerationProposalStale(state.editor),
	);
	const hasSystemPrompt = useInstructorRoomAuthoring(
		(state) => state.editor.draft.stakeholder.systemPrompt.trim().length > 0,
	);
	const speechProfileChangedSinceGeneration = useInstructorRoomAuthoring(
		(state) =>
			state.editor.draft.generatedSpeechProfileId !== null &&
			state.editor.draft.generatedSpeechProfileId !==
				state.editor.draft.stakeholder.speechProfileId,
	);
	const applyDraftCommand = useInstructorRoomAuthoring(
		(state) => state.applyDraftCommand,
	);
	const generateStakeholderDraft = useInstructorRoomAuthoring(
		(state) => state.generateStakeholderDraft,
	);
	const speechProfile =
		speechProfiles.find((profile) => profile.id === speechProfileId) ??
		speechProfiles[0];
	const generating =
		generation.status ===
		INSTRUCTOR_ROOM_STAKEHOLDER_GENERATION_STATUS.GENERATING;
	const updatePromptAuthoring = (
		change: Partial<InstructorRoomPromptAuthoringDraft>,
	) =>
		applyDraftCommand({
			type: INSTRUCTOR_ROOM_DRAFT_COMMAND.UPDATE_PROMPT_AUTHORING,
			change,
		});

	return (
		<section className="overflow-hidden rounded-2xl border border-border bg-muted/35">
			<header className="flex items-start gap-3 border-b border-border px-5 py-4">
				<span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl bg-foreground text-background">
					<Sparkles className="size-4" strokeWidth={1.75} />
				</span>
				<div>
					<h3 className="text-sm font-semibold">Descreva o caso</h3>
					<p className="mt-1 text-xs leading-5 text-muted-foreground">
						Em linguagem simples. A IA cria a persona, a abertura e um prompt
						protegido no idioma da voz escolhida.
					</p>
					<p className="mt-2 text-xs font-medium text-foreground">
						Idioma atual: {describeSpeechProfileLanguage(speechProfile.locale)}
					</p>
				</div>
			</header>
			<div className="grid gap-5 p-5 sm:grid-cols-2">
				<div className="sm:col-span-2">
					<Field
						label="Cenário do negócio"
						hint="Explique a organização, o trabalho atual e o problema que motivou a aplicação."
					>
						{(id) => (
							<Textarea
								id={id}
								value={authoring.businessScenario}
								onChange={(event) =>
									updatePromptAuthoring({
										businessScenario: event.target.value,
									})
								}
								placeholder="Uma clínica registra agendamentos por mensagens e perde alterações de horário..."
							/>
						)}
					</Field>
				</div>
				<Field
					label="Papel do cliente"
					hint="A função que conhece o processo, sem perfil técnico."
				>
					{(id) => (
						<Input
							id={id}
							value={authoring.stakeholderRole}
							onChange={(event) =>
								updatePromptAuthoring({ stakeholderRole: event.target.value })
							}
							placeholder="Recepcionista da clínica"
						/>
					)}
				</Field>
				<Field label="Objetivo da entrevista">
					{(id) => (
						<Textarea
							id={id}
							value={authoring.interviewGoal}
							onChange={(event) =>
								updatePromptAuthoring({ interviewGoal: event.target.value })
							}
							className="min-h-28"
						/>
					)}
				</Field>
				<div className="sm:col-span-2">
					<p className="mb-3 text-sm font-medium">
						Comportamento na entrevista
					</p>
					<div className="grid gap-2 sm:grid-cols-3">
						{STAKEHOLDER_BEHAVIOR_PRESET_CHOICES.map((choice) => (
							<BehaviorPresetButton
								key={choice.preset}
								title={choice.title}
								description={choice.description}
								selected={
									authoring.conversationBehaviorPreset === choice.preset
								}
								onClick={() =>
									updatePromptAuthoring({
										conversationBehaviorPreset: choice.preset,
									})
								}
							/>
						))}
					</div>
				</div>
				<div className="sm:col-span-2">
					<Field
						label="O que o estudante deve descobrir"
						hint="Liste fatos, exceções, regras e prioridades. A persona revelará cada item quando a pergunta for relevante."
					>
						{(id) => (
							<Textarea
								id={id}
								value={authoring.discoverableInformation}
								onChange={(event) =>
									updatePromptAuthoring({
										discoverableInformation: event.target.value,
									})
								}
								placeholder="Confirmar horários; evitar dois pacientes no mesmo horário; registrar cancelamentos..."
							/>
						)}
					</Field>
				</div>
				<details className="group sm:col-span-2">
					<summary className="cursor-pointer text-sm font-medium text-muted-foreground transition-colors hover:text-foreground">
						Opções avançadas
					</summary>
					<div className="mt-3">
						<Field
							label="Limites adicionais"
							hint="Opcional. Os limites técnicos já são aplicados. Não inclua senhas, chaves ou dados realmente sigilosos no cenário."
						>
							{(id) => (
								<Textarea
									id={id}
									value={authoring.additionalBoundaries}
									onChange={(event) =>
										updatePromptAuthoring({
											additionalBoundaries: event.target.value,
										})
									}
									placeholder="Não informar o orçamento até que o estudante pergunte diretamente."
								/>
							)}
						</Field>
					</div>
				</details>
				<div className="flex flex-col gap-3 sm:col-span-2 sm:flex-row sm:items-center sm:justify-between">
					<p className="text-xs leading-5 text-muted-foreground">
						A geração preenche os campos abaixo. Se você editá-los durante a
						geração, o resultado aparece como proposta para revisão.
					</p>
					<Button
						type="button"
						onClick={() => void generateStakeholderDraft()}
						disabled={generating}
						className="shrink-0 rounded-full active:scale-[0.98]"
					>
						<Sparkles className="size-4" />
						{generating
							? "Gerando rascunho..."
							: hasSystemPrompt
								? "Melhorar rascunho"
								: "Gerar rascunho"}
					</Button>
				</div>
				{generation.status ===
				INSTRUCTOR_ROOM_STAKEHOLDER_GENERATION_STATUS.FAILED ? (
					<p
						role="alert"
						className="sm:col-span-2 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive"
					>
						{generation.message}
					</p>
				) : null}
				{speechProfileChangedSinceGeneration ? (
					<p
						role="alert"
						className="sm:col-span-2 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive"
					>
						A voz mudou. Gere novamente para ajustar todos os campos ao novo
						idioma.
					</p>
				) : null}
				{proposal ? (
					<div
						role="status"
						className="sm:col-span-2 space-y-3 rounded-xl border border-border bg-background px-4 py-3 text-sm"
					>
						<p>
							{proposalStale
								? "A voz ou as informações do caso mudaram durante a geração. Este resultado não corresponde mais ao rascunho; gere novamente."
								: "A geração terminou depois que você editou os campos do stakeholder. Aplicar substitui nome, descrição, primeira mensagem e contexto pelo resultado abaixo."}
						</p>
						<dl className="space-y-1 text-xs text-muted-foreground">
							<dt className="font-medium text-foreground">Nome e papel</dt>
							<dd>{proposal.fields.stakeholderName}</dd>
							<dt className="font-medium text-foreground">Primeira mensagem</dt>
							<dd>{proposal.fields.firstMessage}</dd>
						</dl>
						<div className="flex gap-2">
							{proposalStale ? null : (
								<Button
									type="button"
									size="sm"
									onClick={() =>
										applyDraftCommand({
											type: INSTRUCTOR_ROOM_DRAFT_COMMAND.ACCEPT_STAKEHOLDER_GENERATION_PROPOSAL,
										})
									}
								>
									Aplicar resultado
								</Button>
							)}
							<Button
								type="button"
								size="sm"
								variant="ghost"
								onClick={() =>
									applyDraftCommand({
										type: INSTRUCTOR_ROOM_DRAFT_COMMAND.DISCARD_STAKEHOLDER_GENERATION_PROPOSAL,
									})
								}
							>
								Descartar
							</Button>
						</div>
					</div>
				) : null}
			</div>
		</section>
	);
}

function InstructorRoomStakeholderFields() {
	const stakeholder = useInstructorRoomAuthoring(
		(state) => state.editor.draft.stakeholder,
	);
	const applyDraftCommand = useInstructorRoomAuthoring(
		(state) => state.applyDraftCommand,
	);
	const updateStakeholder = (
		change: Partial<InstructorRoomDraft["stakeholder"]>,
	) =>
		applyDraftCommand({
			type: INSTRUCTOR_ROOM_DRAFT_COMMAND.UPDATE_STAKEHOLDER,
			change,
		});
	const hasText = stakeholder.systemPrompt.trim().length > 0;

	return (
		<div className="space-y-6 border-t border-border pt-6">
			<div>
				<h3 className="text-sm font-semibold">Revisar o stakeholder</h3>
				<p className="mt-1 text-xs leading-5 text-muted-foreground">
					{hasText
						? "Confira o que foi gerado e ajuste o que quiser."
						: "Gere o rascunho acima ou preencha estes campos manualmente."}
				</p>
			</div>
			<Field label="Nome e papel">
				{(id) => (
					<Input
						id={id}
						name="stakeholderName"
						value={stakeholder.stakeholderName}
						onChange={(event) =>
							updateStakeholder({ stakeholderName: event.target.value })
						}
						placeholder="Ana, gerente de operações"
						aria-required
					/>
				)}
			</Field>
			<Field
				label="Descrição curta"
				hint="Ajuda você a reconhecer a persona. Não controla o comportamento da IA."
			>
				{(id) => (
					<Input
						id={id}
						name="stakeholderDescription"
						value={stakeholder.stakeholderDescription}
						onChange={(event) =>
							updateStakeholder({ stakeholderDescription: event.target.value })
						}
						placeholder="Responsável pelo fluxo de pedidos e estoque"
					/>
				)}
			</Field>
			<Field
				label="Primeira mensagem"
				hint="O stakeholder dirá esta mensagem uma única vez ao iniciar a rehearsal."
			>
				{(id) => (
					<Textarea
						id={id}
						name="firstMessage"
						value={stakeholder.firstMessage}
						onChange={(event) =>
							updateStakeholder({ firstMessage: event.target.value })
						}
						placeholder="Olá. Podemos começar quando você estiver pronto."
						aria-required
					/>
				)}
			</Field>
			<Field
				label="Contexto, objetivos e limites"
				hint="Escreva o que a persona sabe, deseja e não pode revelar sem ser perguntada."
			>
				{(id) => (
					<Textarea
						id={id}
						name="systemPrompt"
						value={stakeholder.systemPrompt}
						onChange={(event) =>
							updateStakeholder({ systemPrompt: event.target.value })
						}
						className="min-h-40"
						placeholder="Você é Ana, gerente de operações. Responda apenas com base no contexto da empresa..."
						aria-required
					/>
				)}
			</Field>
		</div>
	);
}
