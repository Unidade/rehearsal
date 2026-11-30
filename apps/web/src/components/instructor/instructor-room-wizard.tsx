import type { RehearsalAssetCatalog } from "@rehearsal/shared/contracts/rehearsal-asset";
import type { ScenarioDraft } from "@rehearsal/shared/contracts/scenario";
import { Link, useBlocker } from "@tanstack/react-router";
import {
	AlertTriangle,
	ArrowLeft,
	ArrowRight,
	Check,
	History,
} from "lucide-react";
import { type FormEvent, useEffect, useMemo, useRef } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
	findInstructorRoomDraftIssues,
	INSTRUCTOR_ROOM_DRAFT_STEP,
	type InstructorRoomDraftStep,
} from "@/lib/instructor-room-draft";
import { cn } from "@/lib/utils";
import {
	INSTRUCTOR_ROOM_SAVE_STATUS,
	isInstructorRoomStepReachable,
} from "@/stores/instructor-room-authoring-store";
import { InstructorRoomActivitiesStep } from "./instructor-room-activities-step";
import { InstructorRoomAppearanceStep } from "./instructor-room-appearance-step";
import {
	InstructorRoomAuthoringProvider,
	useInstructorRoomAuthoring,
	useInstructorRoomAuthoringStoreApi,
} from "./instructor-room-authoring-context";
import { InstructorRoomDetailsStep } from "./instructor-room-details-step";
import { InstructorRoomPersonaStep } from "./instructor-room-persona-step";
import { InstructorRoomReviewStep } from "./instructor-room-review-step";

const LAST_STEP = INSTRUCTOR_ROOM_DRAFT_STEP.REVIEW;

const WIZARD_STEPS = [
	{
		step: INSTRUCTOR_ROOM_DRAFT_STEP.DETAILS,
		label: "Informações",
		description: "Nome, prazo e duração",
		heading: "Informações da sala",
		intro: "Defina o nome, o prazo final e a duração da conversa.",
		Content: InstructorRoomDetailsStep,
	},
	{
		step: INSTRUCTOR_ROOM_DRAFT_STEP.APPEARANCE,
		label: "Aparência",
		description: "Avatar, voz e ambiente",
		heading: "Aparência do stakeholder",
		intro:
			"Escolha como o stakeholder se parece e soa. A prévia mostra exatamente o que o estudante verá.",
		Content: InstructorRoomAppearanceStep,
	},
	{
		step: INSTRUCTOR_ROOM_DRAFT_STEP.PERSONA,
		label: "Persona",
		description: "Caso e conversa",
		heading: "Persona do stakeholder",
		intro:
			"Descreva o caso para a IA preparar o stakeholder e revise o que ele dirá.",
		Content: InstructorRoomPersonaStep,
	},
	{
		step: INSTRUCTOR_ROOM_DRAFT_STEP.ACTIVITIES,
		label: "Atividades",
		description: "Sequência opcional",
		heading: "Atividades",
		intro: "Monte a sequência que o estudante responderá depois da conversa.",
		Content: InstructorRoomActivitiesStep,
	},
	{
		step: INSTRUCTOR_ROOM_DRAFT_STEP.REVIEW,
		label: "Revisão",
		description: "Conferir e criar",
		heading: "Revisar e concluir",
		intro: "Confira o resumo. Cada bloco leva de volta à etapa correspondente.",
		Content: InstructorRoomReviewStep,
	},
] as const satisfies readonly {
	step: InstructorRoomDraftStep;
	label: string;
	description: string;
	heading: string;
	intro: string;
	Content: () => React.ReactNode;
}[];

/**
 * The Room authoring wizard. It owns one authoring store for this Room (see
 * `instructor-room-authoring-store.ts`); its steps read and write that store.
 * Mount it with a `key` per Room so a different Room never inherits this draft
 * or a generation result started for it.
 */
export function InstructorRoomWizard({
	assets,
	initialDraft,
	localDraft,
	title,
	description,
	submitLabel,
	submittingLabel,
	onSave,
}: {
	assets: RehearsalAssetCatalog;
	initialDraft: ScenarioDraft;
	/** Keep an unsaved copy in this browser; for a Room that does not exist yet. */
	localDraft: boolean;
	title: string;
	description: string;
	submitLabel: string;
	submittingLabel: string;
	onSave: (draft: ScenarioDraft) => Promise<void>;
}) {
	return (
		<InstructorRoomAuthoringProvider
			assets={assets}
			initialDraft={initialDraft}
			localDraft={localDraft}
			onSave={onSave}
		>
			<InstructorRoomWizardShell
				localDraft={localDraft}
				title={title}
				description={description}
				submitLabel={submitLabel}
				submittingLabel={submittingLabel}
			/>
		</InstructorRoomAuthoringProvider>
	);
}

function InstructorRoomWizardShell({
	localDraft,
	title,
	description,
	submitLabel,
	submittingLabel,
}: {
	localDraft: boolean;
	title: string;
	description: string;
	submitLabel: string;
	submittingLabel: string;
}) {
	const store = useInstructorRoomAuthoringStoreApi();
	const step = useInstructorRoomAuthoring((state) => state.step);
	const stepNotice = useInstructorRoomAuthoring((state) => state.stepNotice);
	const save = useInstructorRoomAuthoring((state) => state.save);
	const dirty = useInstructorRoomAuthoring((state) => state.dirty);
	const restored = useInstructorRoomAuthoring(
		(state) => state.restoredFromLocalDraft,
	);
	const advanceStep = useInstructorRoomAuthoring((state) => state.advanceStep);
	const retreatStep = useInstructorRoomAuthoring((state) => state.retreatStep);
	const saveDraft = useInstructorRoomAuthoring((state) => state.saveDraft);
	const discardLocalDraft = useInstructorRoomAuthoring(
		(state) => state.discardLocalDraft,
	);
	const saving = save.status === INSTRUCTOR_ROOM_SAVE_STATUS.SAVING;
	const current = WIZARD_STEPS[step];
	const headingRef = useRef<HTMLHeadingElement>(null);
	const previousStepRef = useRef(step);

	// Leaving with unsaved work asks first; a save in flight is not unsaved work.
	const blocker = useBlocker({
		shouldBlockFn: () => store.getState().dirty,
		enableBeforeUnload: () => store.getState().dirty,
		withResolver: true,
	});

	useEffect(() => {
		if (previousStepRef.current === step) return;
		previousStepRef.current = step;
		window.scrollTo({ top: 0, behavior: "smooth" });
		headingRef.current?.focus({ preventScroll: true });
	}, [step]);

	function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (saving) return;
		if (step === LAST_STEP) void saveDraft();
		else advanceStep();
	}

	return (
		<div className="space-y-8 pb-16">
			<header className="max-w-2xl">
				<Link
					to="/instructor/rooms"
					className={cn(
						buttonVariants({ variant: "ghost", size: "sm" }),
						"-ml-3 rounded-full",
					)}
				>
					<ArrowLeft className="size-4" strokeWidth={1.75} />
					Salas
				</Link>
				<h1 className="mt-5 text-3xl font-semibold tracking-tight sm:text-4xl">
					{title}
				</h1>
				<p className="mt-2 max-w-xl text-sm leading-6 text-muted-foreground">
					{description}
				</p>
			</header>

			{restored ? (
				<div
					role="status"
					className="flex flex-col gap-2 rounded-2xl border border-border bg-muted/45 px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between"
				>
					<span className="flex items-center gap-2">
						<History className="size-4 shrink-0" />
						Recuperamos o rascunho que você não terminou neste navegador.
					</span>
					<Button
						type="button"
						variant="ghost"
						size="sm"
						className="self-start rounded-full sm:self-auto"
						onClick={discardLocalDraft}
					>
						Começar do zero
					</Button>
				</div>
			) : null}

			<InstructorRoomWizardStepper />

			<form onSubmit={submit} noValidate className="space-y-8">
				<section
					id={`room-step-${current.step}`}
					role="tabpanel"
					aria-labelledby={`room-step-tab-${current.step}`}
					className="space-y-6"
				>
					<div>
						<h2
							ref={headingRef}
							tabIndex={-1}
							className="text-xl font-semibold tracking-tight outline-none"
						>
							{current.heading}
						</h2>
						<p className="mt-1 max-w-2xl text-sm leading-6 text-muted-foreground">
							{current.intro}
						</p>
					</div>
					<current.Content />
				</section>

				{stepNotice && stepNotice.step === step ? (
					<p
						role="alert"
						className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive"
					>
						{stepNotice.message}
					</p>
				) : null}
				{save.status === INSTRUCTOR_ROOM_SAVE_STATUS.FAILED ? (
					<p
						role="alert"
						className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive"
					>
						{save.message}
					</p>
				) : null}

				<footer className="sticky bottom-0 z-10 flex flex-col gap-3 border-t border-border bg-background/95 py-4 backdrop-blur sm:flex-row sm:items-center sm:justify-between">
					<p className="text-xs text-muted-foreground" aria-live="polite">
						Etapa {step + 1} de {WIZARD_STEPS.length} · {current.description}
						{dirty
							? localDraft
								? " · rascunho guardado neste navegador"
								: " · alterações não salvas"
							: ""}
					</p>
					<div className="flex gap-3">
						{step === INSTRUCTOR_ROOM_DRAFT_STEP.DETAILS ? (
							<Link
								to="/instructor/rooms"
								className={cn(
									buttonVariants({ variant: "ghost" }),
									"rounded-full",
								)}
							>
								Cancelar
							</Link>
						) : (
							<Button
								type="button"
								variant="ghost"
								className="rounded-full"
								onClick={retreatStep}
							>
								<ArrowLeft className="size-4" />
								Voltar
							</Button>
						)}
						{/* Distinct keys keep React from reusing the Continue element as the
						    submit button mid-click. */}
						{step < LAST_STEP ? (
							<Button
								key="continue"
								type="submit"
								className="min-w-32 rounded-full"
							>
								Continuar
								<ArrowRight className="size-4" />
							</Button>
						) : (
							<Button
								key="submit"
								type="submit"
								disabled={saving}
								className="min-w-36 rounded-full active:scale-[0.98]"
							>
								{saving ? submittingLabel : submitLabel}
							</Button>
						)}
					</div>
				</footer>
			</form>

			<ConfirmDialog
				open={blocker.status === "blocked"}
				onOpenChange={(open) => {
					if (!open) blocker.reset?.();
				}}
				title="Sair sem concluir a sala?"
				description={
					localDraft
						? "O rascunho fica guardado neste navegador e você pode retomá-lo ao voltar."
						: "As alterações que você ainda não salvou serão perdidas."
				}
				confirmLabel="Sair"
				cancelLabel="Continuar editando"
				destructive={!localDraft}
				onConfirm={() => blocker.proceed?.()}
			/>
		</div>
	);
}

type StepStatus = "current" | "complete" | "attention" | "pending";

function InstructorRoomWizardStepper() {
	const editor = useInstructorRoomAuthoring((state) => state.editor);
	const step = useInstructorRoomAuthoring((state) => state.step);
	const visitedSteps = useInstructorRoomAuthoring(
		(state) => state.visitedSteps,
	);
	const goToStep = useInstructorRoomAuthoring((state) => state.goToStep);
	const issueSteps = useMemo(
		() =>
			new Set(findInstructorRoomDraftIssues(editor.draft).map((i) => i.step)),
		[editor.draft],
	);

	return (
		<nav aria-label="Etapas da criação">
			<div
				role="tablist"
				className="grid grid-cols-5 gap-1 overflow-hidden rounded-2xl border border-border bg-muted/35 p-1"
			>
				{WIZARD_STEPS.map((item) => {
					const status: StepStatus =
						item.step === step
							? "current"
							: !visitedSteps.includes(item.step)
								? "pending"
								: issueSteps.has(item.step)
									? "attention"
									: "complete";
					const reachable = isInstructorRoomStepReachable(editor, item.step);
					return (
						<button
							key={item.step}
							id={`room-step-tab-${item.step}`}
							type="button"
							role="tab"
							aria-selected={item.step === step}
							aria-controls={`room-step-${item.step}`}
							aria-disabled={!reachable}
							onClick={() => goToStep(item.step)}
							className={cn(
								"flex min-w-0 items-center justify-center gap-2 rounded-xl px-2 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/40 md:justify-start md:px-3",
								status === "current"
									? "bg-background shadow-sm"
									: "text-muted-foreground",
								reachable
									? "hover:text-foreground"
									: "cursor-not-allowed opacity-50",
							)}
						>
							<span
								className={cn(
									"flex size-7 shrink-0 items-center justify-center rounded-lg border font-mono text-xs",
									status === "current" &&
										"border-primary bg-primary text-primary-foreground",
									status === "complete" && "border-foreground",
									status === "attention" &&
										"border-destructive text-destructive",
								)}
							>
								{status === "complete" ? (
									<Check className="size-3.5" aria-label="Etapa concluída" />
								) : status === "attention" ? (
									<AlertTriangle
										className="size-3.5"
										aria-label="Etapa com pendência"
									/>
								) : (
									item.step + 1
								)}
							</span>
							<span className="hidden min-w-0 md:block">
								<strong className="block truncate text-sm font-medium text-foreground">
									{item.label}
								</strong>
								<span className="block truncate text-xs">
									{item.description}
								</span>
							</span>
						</button>
					);
				})}
			</div>
		</nav>
	);
}
