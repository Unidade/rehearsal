import { AlertTriangle, Loader2, Mic, MicOff } from "lucide-react";
import { memo, useEffect } from "react";
import { useMicrophoneCheck } from "@/hooks/useMicrophoneCheck";

/**
 * The microphone check on the preparation screen. It runs while nothing is
 * live, so the permission prompt, the device labels and the level preview all
 * happen before the Rehearsal claims the device — the conversation hook then
 * only ever opens a microphone the Student has already confirmed.
 */
export const MicrophoneCheckPanel = memo(function MicrophoneCheckPanel({
	release,
}: {
	/** Set once the Student starts, so the preview hands the device back. */
	release: boolean;
}) {
	const check = useMicrophoneCheck(true);
	const isBlocked = check.status === "denied" || check.status === "unavailable";
	// The meter reads RMS, which sits low for ordinary speech; the gain only
	// affects the bar, never a decision.
	const meterValue = Math.min(1, check.level * 6);

	useEffect(() => {
		if (release) check.release();
	}, [release, check.release]);

	return (
		<section className="rounded-lg border border-border p-5">
			<h2 className="flex items-center gap-2 text-sm font-medium">
				{isBlocked ? (
					<AlertTriangle className="size-4 text-destructive" aria-hidden />
				) : (
					<Mic className="size-4" strokeWidth={1.75} aria-hidden />
				)}
				Teste seu microfone
			</h2>

			<p className="mt-1 text-xs leading-5 text-muted-foreground">
				{check.error ??
					"Escolha a entrada e fale: a barra precisa se mexer antes de você começar."}
			</p>

			<label className="mt-3 block">
				<span className="sr-only">Microfone</span>
				<select
					value={check.activeDeviceId ?? ""}
					onChange={(event) => check.select(event.target.value || null)}
					disabled={isBlocked}
					className="w-full rounded-lg border border-border bg-background px-2.5 py-2 text-sm disabled:opacity-50"
				>
					{check.devices.length === 0 ? (
						<option value="">Padrão do navegador</option>
					) : null}
					{check.devices.map((device) => (
						<option key={device.deviceId} value={device.deviceId}>
							{device.label}
						</option>
					))}
				</select>
			</label>

			<div className="mt-3 flex items-center gap-2">
				{check.status === "requesting" ? (
					<Loader2
						className="size-4 shrink-0 animate-spin text-muted-foreground"
						aria-hidden
					/>
				) : check.status === "ready" ? (
					<Mic className="size-4 shrink-0 text-muted-foreground" aria-hidden />
				) : (
					<MicOff
						className="size-4 shrink-0 text-muted-foreground"
						aria-hidden
					/>
				)}
				<div
					className="h-2 flex-1 overflow-hidden rounded-full bg-muted"
					role="progressbar"
					aria-label="Nível do microfone"
					aria-valuemin={0}
					aria-valuemax={1}
					aria-valuenow={Number(check.level.toFixed(2))}
				>
					<div
						className="h-full rounded-full bg-primary transition-[width] duration-75"
						style={{ width: `${meterValue * 100}%` }}
					/>
				</div>
			</div>
		</section>
	);
});
