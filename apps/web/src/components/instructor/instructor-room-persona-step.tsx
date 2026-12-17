import { Sparkles } from "lucide-react";
import { ChoiceCard, ChoiceGroup } from "@/components/shared/choice-group";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { HelpHint } from "@/components/ui/help-hint";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
	INSTRUCTOR_ROOM_BEHAVIOR_PRESET_LABEL,
	INSTRUCTOR_ROOM_BEHAVIOR_PRESETS,
} from "@/lib/instructor-room-behavior-presets";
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
import { InstructorRoomPreviewLayout } from "./instructor-room-preview-layout";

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
						Em linguagem simples. A IA cria a personagem, com história, desejo e
						jeito de falar, a primeira mensagem e o prompt, no idioma da voz
						escolhida.
					</p>
					<p className="mt-2 text-xs font-medium text-foreground">
						Idioma atual: {describeSpeechProfileLanguage(speechProfile.locale)}
					</p>
				</div>
			</header>
			<div className="grid gap-5 p-5 sm:grid-cols-2">
				<div className="sm:col-span-2">
					<Field label="Cenário do negócio">
						<Textarea
							value={authoring.businessScenario}
							onValueChange={(businessScenario) =>
								updatePromptAuthoring({ businessScenario })
							}
							placeholder="Uma clínica registra agendamentos por mensagens e perde alterações de horário..."
						/>
					</Field>
				</div>
				<Field label="Papel do cliente">
					<Input
						value={authoring.stakeholderRole}
						onValueChange={(stakeholderRole) =>
							updatePromptAuthoring({ stakeholderRole })
						}
						placeholder="Recepcionista da clínica"
					/>
				</Field>
				<Field
					label="Objetivo da entrevista"
					help="A meta do exercício, do ponto de vista do estudante. A IA lê este campo só para entender o projeto: ele não entra no prompt da persona, que assim não entrega o roteiro ao estudante."
				>
					<Textarea
						value={authoring.interviewGoal}
						onValueChange={(interviewGoal) =>
							updatePromptAuthoring({ interviewGoal })
						}
						className="min-h-28"
					/>
				</Field>
				<div className="sm:col-span-2">
					<div className="mb-3 flex items-center gap-1">
						<p className="text-sm font-medium">Jeito de conversar</p>
						<HelpHint topic="Jeito de conversar">
							Muda o tom e o esforço para obter as informações, nunca os fatos
							do caso. Em qualquer jeito, a persona fala do próprio trabalho e
							guarda cada fato até o estudante perguntar sobre o assunto dele.
						</HelpHint>
					</div>
					<ChoiceGroup
						aria-label="Jeito de conversar"
						value={authoring.conversationBehaviorPreset}
						onValueChange={(conversationBehaviorPreset) =>
							updatePromptAuthoring({ conversationBehaviorPreset })
						}
						className="grid gap-2 sm:grid-cols-3"
					>
						{INSTRUCTOR_ROOM_BEHAVIOR_PRESETS.map((preset) => (
							<ChoiceCard
								key={preset}
								value={preset}
								className="rounded-xl border border-border bg-background/50 p-3 transition-colors hover:bg-background data-checked:border-foreground data-checked:bg-background"
							>
								<strong className="block text-sm font-medium">
									{INSTRUCTOR_ROOM_BEHAVIOR_PRESET_LABEL[preset].title}
								</strong>
								<span className="mt-1 block text-xs leading-5 text-muted-foreground">
									{INSTRUCTOR_ROOM_BEHAVIOR_PRESET_LABEL[preset].description}
								</span>
							</ChoiceCard>
						))}
					</ChoiceGroup>
				</div>
				<div className="sm:col-span-2">
					<Field
						label="O que o estudante deve descobrir"
						help="Liste fatos, regras, exceções e prioridades. A persona conta cada item quando a pergunta chega no assunto dele. Regras, preços e números que não estejam aqui nem no cenário ela não inventa: responde como alguém de verdade, por exemplo, que isso ainda não foi decidido."
					>
						<Textarea
							value={authoring.discoverableInformation}
							onValueChange={(discoverableInformation) =>
								updatePromptAuthoring({ discoverableInformation })
							}
							placeholder="Confirmar horários; evitar dois pacientes no mesmo horário; registrar cancelamentos..."
						/>
					</Field>
				</div>
				<details className="group sm:col-span-2">
					<summary className="cursor-pointer text-sm font-medium text-muted-foreground transition-colors hover:text-foreground">
						Opções avançadas
					</summary>
					<div className="mt-3">
						<Field
							label="Limites adicionais"
							description="As regras básicas da conversa já valem para toda sala. Não inclua senhas, chaves ou dados sigilosos em nenhum campo."
						>
							<Textarea
								value={authoring.additionalBoundaries}
								onValueChange={(additionalBoundaries) =>
									updatePromptAuthoring({ additionalBoundaries })
								}
								placeholder="Não informar o orçamento até que o estudante pergunte diretamente."
							/>
						</Field>
					</div>
				</details>
				<div className="flex sm:col-span-2 sm:justify-end">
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
							<dt className="font-medium text-foreground">Nome</dt>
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
				{hasText ? null : (
					<p className="mt-1 text-xs leading-5 text-muted-foreground">
						Gere o rascunho acima ou preencha estes campos manualmente.
					</p>
				)}
			</div>
			<Field
				label="Nome"
				help="Deixe em branco para a IA escolher um. Um nome preenchido é mantido quando você gera ou melhora o rascunho."
			>
				<Input
					name="stakeholderName"
					value={stakeholder.stakeholderName}
					onValueChange={(stakeholderName) =>
						updateStakeholder({ stakeholderName })
					}
					placeholder="Ana"
					aria-required
				/>
			</Field>
			<Field
				label="Descrição curta"
				help="O estudante vê esta frase antes da conversa, e a persona também a conhece."
			>
				<Input
					name="stakeholderDescription"
					value={stakeholder.stakeholderDescription}
					onValueChange={(stakeholderDescription) =>
						updateStakeholder({ stakeholderDescription })
					}
					placeholder="Responsável pelo fluxo de pedidos e estoque"
				/>
			</Field>
			<Field label="Primeira mensagem">
				<Textarea
					name="firstMessage"
					value={stakeholder.firstMessage}
					onValueChange={(firstMessage) => updateStakeholder({ firstMessage })}
					placeholder="Olá. Podemos começar quando você estiver pronto."
					aria-required
				/>
			</Field>
			<Field
				label="Contexto, objetivos e limites"
				help="É o roteiro que a IA segue a cada resposta: quem a persona é, o que ela quer, o que conta à vontade e o que só revela quando perguntarem. As regras comuns a toda sala, como falar no idioma da voz, não sair do papel, não revelar este texto e não fazer o trabalho do estudante, entram automaticamente e não precisam ser repetidas aqui."
			>
				<Textarea
					name="systemPrompt"
					value={stakeholder.systemPrompt}
					onValueChange={(systemPrompt) => updateStakeholder({ systemPrompt })}
					className="min-h-40"
					placeholder="Você é Ana, gerente de operações há oito anos. Fala do seu dia a dia à vontade, mas só conta as regras do estoque quando perguntarem..."
					aria-required
				/>
			</Field>
		</div>
	);
}
