import { CalendarClock, Check, LayoutTemplate } from "lucide-react";
import { useId, useState } from "react";
import { Input } from "@/components/ui/input";
import { INSTRUCTOR_ROOM_BEHAVIOR_PRESET_LABEL } from "@/lib/instructor-room-behavior-presets";
import {
	INSTRUCTOR_ROOM_DRAFT_COMMAND,
	type InstructorRoomDraft,
} from "@/lib/instructor-room-draft";
import {
	chooseInstructorRoomTemplateAssets,
	findInstructorRoomAppliedTemplate,
	INSTRUCTOR_ROOM_TEMPLATE_LOCALES,
	INSTRUCTOR_ROOM_TEMPLATE_SUGGESTED_NAMES,
	INSTRUCTOR_ROOM_TEMPLATES,
	type InstructorRoomTemplate,
	type InstructorRoomTemplateLocale,
} from "@/lib/instructor-room-templates";
import { cn } from "@/lib/utils";
import {
	useInstructorRoomAssets,
	useInstructorRoomAuthoring,
} from "./instructor-room-authoring-context";
import { Field, HelpHint } from "./instructor-room-draft-fields";

const INSTRUCTOR_ROOM_TEMPLATE_LOCALE_LABEL = {
	"pt-BR": "Português",
	"en-US": "English",
} as const satisfies Record<InstructorRoomTemplateLocale, string>;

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
					<Field label="Nome da sala">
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
						hint={`Fuso horário: ${draft.authoringTimezone}.`}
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
					<Field label="Duração máxima da conversa">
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
	const assets = useInstructorRoomAssets();
	const businessScenario = useInstructorRoomAuthoring(
		(state) => state.editor.draft.promptAuthoring.businessScenario,
	);
	const stakeholder = useInstructorRoomAuthoring(
		(state) => state.editor.draft.stakeholder,
	);
	const hasStakeholderText = stakeholder.systemPrompt.trim().length > 0;
	const applyDraftCommand = useInstructorRoomAuthoring(
		(state) => state.applyDraftCommand,
	);
	const applied = findInstructorRoomAppliedTemplate(businessScenario);
	const voiceLocale = assets.speechProfiles.find(
		(profile) => profile.id === stakeholder.speechProfileId,
	)?.locale;
	const [chosenLocale, setChosenLocale] =
		useState<InstructorRoomTemplateLocale | null>(null);
	const titleId = useId();
	const locale: InstructorRoomTemplateLocale =
		chosenLocale ??
		applied?.locale ??
		(voiceLocale === "en-US" ? "en-US" : "pt-BR");
	if (!applied && (businessScenario.trim() || hasStakeholderText)) return null;

	const applyTemplate = (template: InstructorRoomTemplate) => {
		const templateCase = template.cases[locale];
		applyDraftCommand({
			type: INSTRUCTOR_ROOM_DRAFT_COMMAND.APPLY_CASE_TEMPLATE,
			roomName: templateCase.roomName,
			stakeholderName: templateCase.stakeholderName,
			promptAuthoring: {
				...templateCase.promptAuthoring,
				conversationBehaviorPreset: template.conversationBehaviorPreset,
			},
			replaceableNames: INSTRUCTOR_ROOM_TEMPLATE_SUGGESTED_NAMES,
			...chooseInstructorRoomTemplateAssets(
				template,
				locale,
				stakeholder,
				assets,
			),
		});
	};

	return (
		<fieldset aria-labelledby={titleId}>
			<div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
				<div className="flex items-center gap-2 text-sm font-medium">
					<LayoutTemplate className="size-4 shrink-0" aria-hidden />
					<span id={titleId}>
						Começar de um modelo{" "}
						<span className="font-normal text-muted-foreground">
							(opcional)
						</span>
					</span>
					<HelpHint topic="Começar de um modelo">
						Preenche o caso da etapa Persona, os nomes da sala e do stakeholder,
						uma voz no idioma escolhido e um avatar combinando. Nomes que você
						digitou ficam como estão, e você revisa tudo antes de criar a sala.
					</HelpHint>
				</div>
				<fieldset className="inline-flex shrink-0 rounded-full border border-border bg-background/60 p-0.5 text-xs">
					<legend className="sr-only">Idioma do modelo</legend>
					{INSTRUCTOR_ROOM_TEMPLATE_LOCALES.map((option) => (
						<button
							key={option}
							type="button"
							aria-pressed={locale === option}
							onClick={() => setChosenLocale(option)}
							className={cn(
								"rounded-full px-3 py-1 transition-colors focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/40",
								locale === option
									? "bg-foreground text-background"
									: "text-muted-foreground hover:text-foreground",
							)}
						>
							{INSTRUCTOR_ROOM_TEMPLATE_LOCALE_LABEL[option]}
						</button>
					))}
				</fieldset>
			</div>
			<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
				{INSTRUCTOR_ROOM_TEMPLATES.map((template) => {
					const templateCase = template.cases[locale];
					const selected = template.id === applied?.template.id;
					return (
						<button
							key={template.id}
							type="button"
							aria-pressed={selected}
							onClick={() => applyTemplate(template)}
							className={cn(
								"group flex flex-col overflow-hidden rounded-xl border p-0 text-left transition-colors focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/40",
								selected
									? "border-foreground bg-background"
									: "border-border bg-background/50 hover:bg-background",
							)}
						>
							<img
								src={template.imagePath}
								alt=""
								width={320}
								height={160}
								loading="lazy"
								className="aspect-[2/1] w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
							/>
							<span className="block p-3">
								<strong className="flex items-center justify-between gap-2 text-sm font-medium">
									{templateCase.title}
									{selected ? <Check className="size-3.5 shrink-0" /> : null}
								</strong>
								<span className="mt-1 block text-xs leading-5 text-muted-foreground">
									{templateCase.description}
								</span>
								<span className="mt-2 inline-flex rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
									{templateCase.stakeholderName} ·{" "}
									{
										INSTRUCTOR_ROOM_BEHAVIOR_PRESET_LABEL[
											template.conversationBehaviorPreset
										].title
									}
								</span>
							</span>
						</button>
					);
				})}
			</div>
		</fieldset>
	);
}
