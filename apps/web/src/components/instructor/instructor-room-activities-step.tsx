import { ACTIVITY_TYPE } from "@rehearsal/shared";
import {
	ArrowDown,
	ArrowUp,
	FileText,
	ListChecks,
	Plus,
	Trash2,
} from "lucide-react";
import type { Dispatch, ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
	createInstructorRoomActivityDraft,
	INSTRUCTOR_ROOM_DRAFT_COMMAND,
	type InstructorRoomActivityDraft,
	type InstructorRoomDraftCommand,
} from "@/lib/instructor-room-draft";
import { useInstructorRoomAuthoring } from "./instructor-room-authoring-context";
import { Field } from "./instructor-room-draft-fields";

const createInstructorRoomLocalId = () => crypto.randomUUID();

/** The ordered Activities the Student answers beside the conversation. */
export function InstructorRoomActivitiesStep() {
	const activities = useInstructorRoomAuthoring(
		(state) => state.editor.draft.activities,
	);
	const automaticFeedbackVisible = useInstructorRoomAuthoring(
		(state) => state.editor.draft.stakeholder.automaticFeedbackVisible,
	);
	const dispatch = useInstructorRoomAuthoring(
		(state) => state.applyDraftCommand,
	);
	const addActivity = (type: InstructorRoomActivityDraft["type"]) =>
		dispatch({
			type: INSTRUCTOR_ROOM_DRAFT_COMMAND.ADD_ACTIVITY,
			activity: createInstructorRoomActivityDraft(
				type,
				createInstructorRoomLocalId,
			),
		});

	return (
		<div className="space-y-5">
			{activities.length === 0 ? (
				<div className="rounded-2xl border border-dashed border-border px-6 py-10 text-center">
					<p className="font-medium">Nenhuma atividade</p>
					<p className="mx-auto mt-1 max-w-md text-sm leading-6 text-muted-foreground">
						A sala pode ser criada assim. Adicione atividades se quiser avaliar
						o que o estudante compreendeu.
					</p>
				</div>
			) : (
				<ol className="space-y-4">
					{activities.map((activity, index) => (
						<InstructorRoomActivityCard
							key={activity.id}
							activity={activity}
							position={index}
							total={activities.length}
							dispatch={dispatch}
						/>
					))}
				</ol>
			)}
			<div className="grid gap-3 sm:grid-cols-2">
				<AddInstructorRoomActivityButton
					icon={<ListChecks className="size-5" />}
					title="Escolha única"
					description="Alternativas com correção automática"
					onClick={() => addActivity(ACTIVITY_TYPE.SINGLE_CHOICE)}
				/>
				<AddInstructorRoomActivityButton
					icon={<FileText className="size-5" />}
					title="Resposta em texto"
					description="Resposta aberta para revisão do instrutor"
					onClick={() => addActivity(ACTIVITY_TYPE.FREE_TEXT)}
				/>
			</div>
			<label className="flex items-start gap-3 rounded-2xl border border-border bg-muted/35 px-5 py-4 text-sm">
				<input
					type="checkbox"
					className="mt-1"
					checked={automaticFeedbackVisible}
					onChange={(event) =>
						dispatch({
							type: INSTRUCTOR_ROOM_DRAFT_COMMAND.UPDATE_STAKEHOLDER,
							change: { automaticFeedbackVisible: event.target.checked },
						})
					}
				/>
				<span>
					<span className="font-medium">
						Mostrar a correção automática ao aluno
					</span>
					<span className="mt-0.5 block text-xs leading-5 text-muted-foreground">
						{automaticFeedbackVisible
							? "Depois de finalizar a rehearsal, o aluno vê se acertou cada atividade de escolha única e a mensagem que você escreveu. Antes disso, a correção fica oculta para não revelar o gabarito."
							: "O aluno nunca vê a correção automática; ela aparece somente na sua revisão das evidências. Suas avaliações das respostas em texto e o parecer geral aparecem para ele depois que a rehearsal termina."}
					</span>
				</span>
			</label>
		</div>
	);
}

function InstructorRoomActivityCard({
	activity,
	position,
	total,
	dispatch,
}: {
	activity: InstructorRoomActivityDraft;
	position: number;
	total: number;
	dispatch: Dispatch<InstructorRoomDraftCommand>;
}) {
	const isChoice = activity.type === ACTIVITY_TYPE.SINGLE_CHOICE;
	const activityId = activity.id;
	const updateActivity = (
		change: Partial<
			Pick<InstructorRoomActivityDraft, "title" | "prompt" | "required">
		>,
	) =>
		dispatch({
			type: INSTRUCTOR_ROOM_DRAFT_COMMAND.UPDATE_ACTIVITY,
			activityId,
			change,
		});
	const moveActivity = (direction: -1 | 1) =>
		dispatch({
			type: INSTRUCTOR_ROOM_DRAFT_COMMAND.MOVE_ACTIVITY,
			activityId,
			direction,
		});

	return (
		<li className="overflow-hidden rounded-2xl border border-border bg-background">
			<header className="flex items-center gap-3 border-b border-border bg-muted/40 px-4 py-3">
				<span className="flex size-8 items-center justify-center rounded-lg bg-foreground font-mono text-xs text-background">
					{position + 1}
				</span>
				<div className="min-w-0 flex-1">
					<p className="truncate text-sm font-medium">
						{activity.title || `Atividade ${position + 1}`}
					</p>
					<p className="text-xs text-muted-foreground">
						{isChoice ? "Escolha única" : "Resposta em texto"}
					</p>
				</div>
				<div className="flex items-center gap-1">
					<Button
						type="button"
						variant="ghost"
						size="icon-sm"
						disabled={position === 0}
						onClick={() => moveActivity(-1)}
						aria-label="Mover atividade para cima"
					>
						<ArrowUp className="size-4" />
					</Button>
					<Button
						type="button"
						variant="ghost"
						size="icon-sm"
						disabled={position === total - 1}
						onClick={() => moveActivity(1)}
						aria-label="Mover atividade para baixo"
					>
						<ArrowDown className="size-4" />
					</Button>
					<Button
						type="button"
						variant="ghost"
						size="icon-sm"
						onClick={() =>
							dispatch({
								type: INSTRUCTOR_ROOM_DRAFT_COMMAND.REMOVE_ACTIVITY,
								activityId,
							})
						}
						aria-label="Remover atividade"
						className="text-muted-foreground hover:text-destructive"
					>
						<Trash2 className="size-4" />
					</Button>
				</div>
			</header>
			<div className="grid gap-5 p-5 sm:grid-cols-2">
				<Field label="Título">
					{(id) => (
						<Input
							id={id}
							name={`activity-${activityId}-title`}
							value={activity.title}
							onChange={(event) =>
								updateActivity({ title: event.target.value })
							}
							placeholder="Prioridades do projeto"
							required
						/>
					)}
				</Field>
				<label className="flex items-center gap-2 self-end pb-3 text-sm font-medium">
					<input
						type="checkbox"
						checked={activity.required}
						onChange={(event) =>
							updateActivity({ required: event.target.checked })
						}
					/>
					Obrigatória para finalizar a rehearsal
				</label>
				<div className="sm:col-span-2">
					<Field label="Enunciado">
						{(id) => (
							<Textarea
								id={id}
								name={`activity-${activityId}-prompt`}
								value={activity.prompt}
								onChange={(event) =>
									updateActivity({ prompt: event.target.value })
								}
								placeholder="Qual requisito deve ser priorizado?"
								required
							/>
						)}
					</Field>
				</div>
				{isChoice ? (
					<fieldset className="sm:col-span-2">
						<legend className="mb-3 text-sm font-medium">
							Alternativas{" "}
							<span className="font-normal text-muted-foreground">
								· marque a correta
							</span>
						</legend>
						<div className="space-y-2">
							{activity.options.map((option, index) => (
								<div key={option.id} className="flex items-center gap-2">
									<input
										type="radio"
										name={`correct-${activityId}`}
										checked={activity.correctOptionId === option.id}
										onChange={() =>
											dispatch({
												type: INSTRUCTOR_ROOM_DRAFT_COMMAND.SELECT_CORRECT_ACTIVITY_OPTION,
												activityId,
												optionId: option.id,
											})
										}
										aria-label={`Marcar alternativa ${index + 1} como correta`}
									/>
									<Input
										name={`activity-${activityId}-option-${index}`}
										value={option.label}
										onChange={(event) =>
											dispatch({
												type: INSTRUCTOR_ROOM_DRAFT_COMMAND.UPDATE_ACTIVITY_OPTION,
												activityId,
												optionId: option.id,
												label: event.target.value,
											})
										}
										placeholder={`Alternativa ${index + 1}`}
										required
									/>
									<Button
										type="button"
										variant="ghost"
										size="icon-sm"
										disabled={activity.options.length <= 2}
										onClick={() =>
											dispatch({
												type: INSTRUCTOR_ROOM_DRAFT_COMMAND.REMOVE_ACTIVITY_OPTION,
												activityId,
												optionId: option.id,
											})
										}
										aria-label={`Remover alternativa ${index + 1}`}
									>
										<Trash2 className="size-4" />
									</Button>
								</div>
							))}
						</div>
						{activity.correctOptionId === null ? (
							<p className="mt-2 text-xs text-muted-foreground">
								Marque a alternativa correta antes de salvar.
							</p>
						) : null}
						<Button
							type="button"
							variant="ghost"
							size="sm"
							className="mt-2"
							onClick={() =>
								dispatch({
									type: INSTRUCTOR_ROOM_DRAFT_COMMAND.ADD_ACTIVITY_OPTION,
									activityId,
									optionId: createInstructorRoomLocalId(),
								})
							}
						>
							<Plus className="size-4" />
							Adicionar alternativa
						</Button>
					</fieldset>
				) : null}
			</div>
		</li>
	);
}

function AddInstructorRoomActivityButton({
	icon,
	title,
	description,
	onClick,
}: {
	icon: ReactNode;
	title: string;
	description: string;
	onClick: () => void;
}) {
	return (
		<button
			type="button"
			onClick={onClick}
			className="group flex items-center gap-3 rounded-2xl border border-border p-4 text-left transition-colors hover:border-foreground/30 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/40"
		>
			<span className="flex size-10 items-center justify-center rounded-xl bg-muted text-muted-foreground group-hover:text-foreground">
				{icon}
			</span>
			<span className="flex-1">
				<strong className="block text-sm font-medium">{title}</strong>
				<span className="text-xs text-muted-foreground">{description}</span>
			</span>
			<Plus className="size-4 text-muted-foreground" />
		</button>
	);
}
