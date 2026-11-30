import { CalendarClock, Check, LayoutTemplate } from "lucide-react";
import { Input } from "@/components/ui/input";
import {
	INSTRUCTOR_ROOM_DRAFT_COMMAND,
	type InstructorRoomDraft,
} from "@/lib/instructor-room-draft";
import { INSTRUCTOR_ROOM_TEMPLATES } from "@/lib/instructor-room-templates";
import { cn } from "@/lib/utils";
import { useInstructorRoomAuthoring } from "./instructor-room-authoring-context";
import { Field } from "./instructor-room-draft-fields";

/** Room name, due date in its authoring zone, and conversation duration. */
export function InstructorRoomDetailsStep() {
	const draft = useInstructorRoomAuthoring((state) => state.editor.draft);
	const applyDraftCommand = useInstructorRoomAuthoring(
		(state) => state.applyDraftCommand,
	);
	const updateRoomDetails = (
		change: Partial<
			Pick<
				InstructorRoomDraft,
				"name" | "dueAtWallTime" | "conversationDurationMinutes"
			>
		>,
	) =>
		applyDraftCommand({
			type: INSTRUCTOR_ROOM_DRAFT_COMMAND.UPDATE_ROOM_DETAILS,
			change,
		});

	return (
		<div className="space-y-6">
			<div className="overflow-hidden rounded-2xl bg-muted/45 lg:grid lg:grid-cols-[minmax(0,1.25fr)_minmax(18rem,0.75fr)]">
				<div className="p-5 sm:p-7 lg:border-r lg:border-border">
					<Field
						label="Nome da sala"
						hint="Use um nome que ajude a localizar esta prática depois."
					>
						{(id) => (
							<Input
								id={id}
								name="name"
								value={draft.name}
								onChange={(event) =>
									updateRoomDetails({ name: event.target.value })
								}
								placeholder="Entrevista com gerente de operações"
								aria-required
								autoFocus
								className="h-12 bg-background text-base"
							/>
						)}
					</Field>
				</div>
				<div className="min-w-0 space-y-6 border-t border-border p-5 sm:p-7 lg:border-t-0">
					<Field
						label="Prazo final"
						hint={`Data e hora de encerramento. Fuso horário: ${draft.authoringTimezone}.`}
					>
						{(id) => (
							<div className="relative min-w-0">
								<CalendarClock className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
								<Input
									id={id}
									name="dueAt"
									type="datetime-local"
									value={draft.dueAtWallTime}
									onChange={(event) =>
										updateRoomDetails({ dueAtWallTime: event.target.value })
									}
									aria-required
									className="h-12 w-full min-w-0 bg-background pl-10 text-sm tracking-normal tabular-nums"
								/>
							</div>
						)}
					</Field>
					<Field
						label="Duração máxima da conversa"
						hint="Tempo disponível por estudante."
					>
						{(id) => (
							<div className="relative">
								<Input
									id={id}
									name="conversationDurationMinutes"
									type="number"
									min={1}
									step={1}
									value={draft.conversationDurationMinutes}
									onChange={(event) =>
										updateRoomDetails({
											conversationDurationMinutes: event.target.value,
										})
									}
									aria-required
									className="h-12 bg-background pr-20 text-base tabular-nums"
								/>
								<span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
									minutos
								</span>
							</div>
						)}
					</Field>
				</div>
			</div>
			<InstructorRoomTemplatePicker />
		</div>
	);
}

/** Optional starting cases; shown until the Instructor has written a case of their own. */
function InstructorRoomTemplatePicker() {
	const businessScenario = useInstructorRoomAuthoring(
		(state) => state.editor.draft.promptAuthoring.businessScenario,
	);
	const hasStakeholderText = useInstructorRoomAuthoring(
		(state) => state.editor.draft.stakeholder.systemPrompt.trim().length > 0,
	);
	const applyDraftCommand = useInstructorRoomAuthoring(
		(state) => state.applyDraftCommand,
	);
	const appliedTemplate = INSTRUCTOR_ROOM_TEMPLATES.find(
		(template) =>
			template.promptAuthoring.businessScenario === businessScenario,
	);
	if (!appliedTemplate && (businessScenario.trim() || hasStakeholderText))
		return null;

	return (
		<fieldset>
			<legend className="mb-1 flex items-center gap-2 text-sm font-medium">
				<LayoutTemplate className="size-4" />
				Começar de um modelo{" "}
				<span className="font-normal text-muted-foreground">(opcional)</span>
			</legend>
			<p className="mb-3 text-xs leading-5 text-muted-foreground">
				Preenche o caso da etapa Persona. Você revisa e ajusta tudo antes de
				criar a sala.
			</p>
			<div className="grid gap-2 sm:grid-cols-3">
				{INSTRUCTOR_ROOM_TEMPLATES.map((template) => {
					const applied = template.id === appliedTemplate?.id;
					return (
						<button
							key={template.id}
							type="button"
							aria-pressed={applied}
							onClick={() =>
								applyDraftCommand({
									type: INSTRUCTOR_ROOM_DRAFT_COMMAND.APPLY_CASE_TEMPLATE,
									roomName: template.roomName,
									promptAuthoring: template.promptAuthoring,
								})
							}
							className={cn(
								"rounded-xl border p-3 text-left transition-colors focus-visible:ring-3 focus-visible:ring-ring/40",
								applied
									? "border-foreground bg-background"
									: "border-border bg-background/50 hover:bg-background",
							)}
						>
							<strong className="flex items-center justify-between gap-2 text-sm font-medium">
								{template.title}
								{applied ? <Check className="size-3.5" /> : null}
							</strong>
							<span className="mt-1 block text-xs leading-5 text-muted-foreground">
								{template.description}
							</span>
						</button>
					);
				})}
			</div>
		</fieldset>
	);
}
