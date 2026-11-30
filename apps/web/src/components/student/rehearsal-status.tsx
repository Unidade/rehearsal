import type { StudentRehearsalSummary } from "@rehearsal/shared/contracts/student";
import { cn } from "@/lib/utils";

export type RehearsalStatus = StudentRehearsalSummary["status"];

const STATUS_PRESENTATION = {
	in_progress: {
		label: "Em andamento",
		className: "border-primary/30 bg-primary/10 text-primary",
		hint: "Continue a conversa e responda às atividades.",
	},
	completed: {
		label: "Concluída",
		className: "border-emerald-600/30 bg-emerald-600/10 text-emerald-700",
		hint: "Somente leitura. Consulte o histórico e o feedback.",
	},
	expired: {
		label: "Prazo encerrado",
		className: "border-amber-600/30 bg-amber-600/10 text-amber-700",
		hint: "O tempo da sala acabou. A rehearsal ficou somente leitura.",
	},
	archived: {
		label: "Sala arquivada",
		className: "border-border bg-muted text-muted-foreground",
		hint: "O instrutor arquivou a sala. Você ainda pode revisar.",
	},
} satisfies Record<
	RehearsalStatus,
	{ label: string; className: string; hint: string }
>;

export function rehearsalStatusHint(status: RehearsalStatus) {
	return STATUS_PRESENTATION[status].hint;
}

export function isRehearsalOpen(status: RehearsalStatus) {
	return status === "in_progress";
}

export function RehearsalStatusBadge({ status }: { status: RehearsalStatus }) {
	const presentation = STATUS_PRESENTATION[status];
	return (
		<span
			className={cn(
				"inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium",
				presentation.className,
			)}
		>
			{presentation.label}
		</span>
	);
}
