import { AlertTriangle, Loader2, Mic, MicOff, RotateCcw } from "lucide-react";
import { useEffect, useId, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import {
	NativeSelect,
	NativeSelectOption,
} from "@/components/ui/native-select";
import type { MicrophoneCheck } from "@/hooks/useMicrophoneCheck";
import { observeMicrophoneLevel } from "@/lib/microphone-level";
import {
	isRehearsalMicrophonePreviewRetryOffered,
	REHEARSAL_MICROPHONE_PREVIEW_CHOICE_KIND,
	REHEARSAL_MICROPHONE_PREVIEW_STATUS,
	type RehearsalMicrophonePreviewChoice,
	type RehearsalMicrophonePreviewStatus,
	resolveRehearsalMicrophonePreviewSelection,
} from "@/lib/rehearsal-microphone-preview";

const MICROPHONE_PREVIEW_STATUS_MESSAGE = {
	[REHEARSAL_MICROPHONE_PREVIEW_STATUS.PENDING]:
		"Permita o acesso ao microfone quando o navegador pedir.",
	[REHEARSAL_MICROPHONE_PREVIEW_STATUS.SWITCHING]: "Trocando de microfone…",
	[REHEARSAL_MICROPHONE_PREVIEW_STATUS.DENIED]:
		"Acesso bloqueado. Libere o microfone nas permissões do site e tente de novo.",
	[REHEARSAL_MICROPHONE_PREVIEW_STATUS.UNAVAILABLE]:
		"Nenhum microfone disponível. Conecte um ou escolha outra entrada.",
	[REHEARSAL_MICROPHONE_PREVIEW_STATUS.BUSY]:
		"Feche outros aplicativos que usam o microfone ou escolha outra entrada.",
	[REHEARSAL_MICROPHONE_PREVIEW_STATUS.ENDED]:
		"O microfone foi desconectado. Escolha uma entrada ou tente de novo.",
	[REHEARSAL_MICROPHONE_PREVIEW_STATUS.MUTED]:
		"O microfone está silenciado no sistema ou no aparelho. Ative-o para começar.",
	[REHEARSAL_MICROPHONE_PREVIEW_STATUS.LIVE]:
		"Fale e confira se a barra se move.",
} satisfies Record<RehearsalMicrophonePreviewStatus, string>;

function MicrophonePreviewStatusIcon({
	status,
}: {
	status: RehearsalMicrophonePreviewStatus;
}) {
	switch (status) {
		case REHEARSAL_MICROPHONE_PREVIEW_STATUS.PENDING:
		case REHEARSAL_MICROPHONE_PREVIEW_STATUS.SWITCHING:
			return (
				<Loader2
					className="size-4 shrink-0 animate-spin text-muted-foreground"
					aria-hidden
				/>
			);
		case REHEARSAL_MICROPHONE_PREVIEW_STATUS.LIVE:
			return <Mic className="size-4 shrink-0 text-primary" aria-hidden />;
		case REHEARSAL_MICROPHONE_PREVIEW_STATUS.MUTED:
			return (
				<MicOff className="size-4 shrink-0 text-destructive" aria-hidden />
			);
		case REHEARSAL_MICROPHONE_PREVIEW_STATUS.DENIED:
		case REHEARSAL_MICROPHONE_PREVIEW_STATUS.UNAVAILABLE:
		case REHEARSAL_MICROPHONE_PREVIEW_STATUS.BUSY:
		case REHEARSAL_MICROPHONE_PREVIEW_STATUS.ENDED:
			return (
				<AlertTriangle
					className="size-4 shrink-0 text-destructive"
					aria-hidden
				/>
			);
	}
}

/** The browser default is always the first choice, so inputs count from 1. */
function labelMicrophonePreviewChoice(
	choice: RehearsalMicrophonePreviewChoice,
	position: number,
) {
	switch (choice.kind) {
		case REHEARSAL_MICROPHONE_PREVIEW_CHOICE_KIND.BROWSER_DEFAULT:
			return "Padrão do navegador";
		case REHEARSAL_MICROPHONE_PREVIEW_CHOICE_KIND.LISTED_INPUT:
			return choice.label || `Microfone ${position}`;
		case REHEARSAL_MICROPHONE_PREVIEW_CHOICE_KIND.UNLISTED_REQUEST:
			return "Microfone escolhido";
	}
}

/**
 * The microphone preview on the preparation screen. It runs while nothing is
 * live, so the permission prompt, the device labels and the level preview all
 * happen before the Rehearsal claims the device — the conversation hook then
 * only ever opens a microphone the Student has already confirmed.
 *
 * The level bar is the track's real signal and only feedback: readiness comes
 * from the track state, never from how loud the Student is.
 */
export function MicrophoneCheckPanel({
	check,
	statusMessageId,
}: {
	check: MicrophoneCheck;
	/** Lets the Start action point at the reason it is unavailable. */
	statusMessageId: string;
}) {
	const meter = useRef<HTMLDivElement>(null);
	useEffect(() => {
		const element = meter.current;
		const bar = element?.firstElementChild;
		if (!element || !(bar instanceof HTMLElement) || !check.track) return;
		let announced = 0;
		const stop = observeMicrophoneLevel(check.track, (level, time) => {
			bar.style.transform = `scaleX(${level})`;
			if (time - announced >= 250) {
				element.setAttribute("aria-valuenow", level.toFixed(2));
				announced = time;
			}
		});
		return () => {
			stop();
			bar.style.transform = "scaleX(0)";
			element.setAttribute("aria-valuenow", "0");
		};
	}, [check.track]);

	const headingId = useId();
	const capturedInputId = useId();
	const selection = resolveRehearsalMicrophonePreviewSelection({
		inputs: check.inputs,
		requestedDeviceId: check.requestedDeviceId,
		capturedDeviceId: check.capturedDeviceId,
	});
	const capturedInputLabel = selection.capturedInput?.label || null;

	return (
		<section
			aria-labelledby={headingId}
			className="rounded-lg border border-border p-5"
		>
			<h2
				id={headingId}
				className="flex items-center gap-2 text-sm font-medium"
			>
				<Mic className="size-4" strokeWidth={1.75} aria-hidden />
				Microfone
			</h2>

			<Field className="mt-3">
				<FieldLabel className="sr-only">Escolher microfone</FieldLabel>
				<NativeSelect
					value={selection.requestedValue}
					onChange={(event) => check.select(event.target.value || null)}
					aria-describedby={capturedInputLabel ? capturedInputId : undefined}
					className="w-full"
				>
					{selection.choices.map((choice, position) => (
						<NativeSelectOption key={choice.value} value={choice.value}>
							{labelMicrophonePreviewChoice(choice, position)}
						</NativeSelectOption>
					))}
				</NativeSelect>
			</Field>
			{capturedInputLabel ? (
				<p
					id={capturedInputId}
					className="mt-1.5 truncate text-xs text-muted-foreground"
				>
					Usando: {capturedInputLabel}
				</p>
			) : null}

			<div className="mt-3 flex items-center gap-2">
				<MicrophonePreviewStatusIcon status={check.status} />
				<div
					className="h-2 flex-1 overflow-hidden rounded-full bg-muted"
					role="progressbar"
					aria-label="Nível do microfone"
					aria-valuemin={0}
					aria-valuemax={1}
					ref={meter}
					aria-valuenow={0}
				>
					<div
						className="h-full rounded-full bg-primary origin-left"
						style={{ transform: "scaleX(0)" }}
					/>
				</div>
			</div>

			<div className="mt-3 flex items-start justify-between gap-3">
				<p
					id={statusMessageId}
					role="status"
					className="text-xs leading-5 text-muted-foreground"
				>
					{MICROPHONE_PREVIEW_STATUS_MESSAGE[check.status]}
				</p>
				{isRehearsalMicrophonePreviewRetryOffered(check.status) ? (
					<Button
						type="button"
						variant="outline"
						size="sm"
						className="shrink-0"
						onClick={check.retry}
					>
						<RotateCcw aria-hidden />
						Tentar de novo
					</Button>
				) : null}
			</div>
		</section>
	);
}
