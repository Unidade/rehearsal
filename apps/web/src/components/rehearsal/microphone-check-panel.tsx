import { AlertTriangle, Loader2, Mic, MicOff, RotateCcw } from "lucide-react";
import { useEffect, useId, useRef } from "react";
import { Button } from "@/components/ui/button";
import type { MicrophoneCheck } from "@/hooks/useMicrophoneCheck";
import { observeMicrophoneLevel } from "@/lib/microphone-level";
import {
	isRehearsalMicrophonePreviewRetryOffered,
	REHEARSAL_MICROPHONE_PREVIEW_STATUS,
	type RehearsalMicrophonePreviewStatus,
} from "@/lib/rehearsal-microphone-preview";

const MICROPHONE_PREVIEW_STATUS_MESSAGE = {
	[REHEARSAL_MICROPHONE_PREVIEW_STATUS.PENDING]:
		"Permita o acesso ao microfone quando o navegador pedir.",
	[REHEARSAL_MICROPHONE_PREVIEW_STATUS.SWITCHING]: "Trocando de microfone…",
	[REHEARSAL_MICROPHONE_PREVIEW_STATUS.DENIED]:
		"Acesso bloqueado. Libere o microfone nas permissões do site e tente de novo.",
	[REHEARSAL_MICROPHONE_PREVIEW_STATUS.UNAVAILABLE]:
		"Nenhum microfone disponível. Conecte um ou escolha outra entrada.",
	[REHEARSAL_MICROPHONE_PREVIEW_STATUS.ENDED]:
		"O microfone foi desconectado. Escolha uma entrada ou tente de novo.",
	[REHEARSAL_MICROPHONE_PREVIEW_STATUS.MUTED]:
		"O microfone está silenciado no sistema ou no aparelho. Ative-o para começar.",
	[REHEARSAL_MICROPHONE_PREVIEW_STATUS.LIVE]:
		"Microfone pronto. Fale para ver o nível.",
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
		case REHEARSAL_MICROPHONE_PREVIEW_STATUS.ENDED:
			return (
				<AlertTriangle
					className="size-4 shrink-0 text-destructive"
					aria-hidden
				/>
			);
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
	const isSelectedDeviceListed = check.devices.some(
		(device) => device.deviceId === check.activeDeviceId,
	);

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

			<label className="mt-3 block">
				<span className="sr-only">Escolher microfone</span>
				<select
					value={isSelectedDeviceListed ? (check.activeDeviceId ?? "") : ""}
					onChange={(event) => check.select(event.target.value || null)}
					className="w-full rounded-lg border border-border bg-background px-2.5 py-2 text-sm"
				>
					{isSelectedDeviceListed ? null : (
						<option value="">Padrão do navegador</option>
					)}
					{check.devices.map((device) => (
						<option key={device.deviceId} value={device.deviceId}>
							{device.label}
						</option>
					))}
				</select>
			</label>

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
