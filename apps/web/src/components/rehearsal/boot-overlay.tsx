import { AlertTriangle, Hand, Loader2, Plug } from "lucide-react";
import { memo } from "react";
import { Button } from "@/components/ui/button";
import type { RehearsalBootState } from "@/hooks/useRehearsalBoot";

export const RehearsalBootOverlay = memo(function RehearsalBootOverlay({
	boot,
	onRetry,
	compact = false,
}: {
	boot: RehearsalBootState;
	onRetry: () => void;
	/** Inside the live card: the icon and title only. */
	compact?: boolean;
}) {
	if (!boot.isOverlayVisible) return null;

	const isError =
		boot.phase === "asset-error" ||
		boot.phase === "session-error" ||
		boot.phase === "audio-error";
	const Icon = isError
		? AlertTriangle
		: boot.phase === "awaiting-gesture"
			? Hand
			: boot.phase === "connecting" || boot.phase === "interrupted"
				? Plug
				: Loader2;

	return (
		<div
			role="status"
			aria-live="polite"
			className={
				compact
					? "absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 bg-background/85 px-3 text-center backdrop-blur-sm"
					: "absolute inset-0 z-20 flex flex-col items-center justify-center gap-4 bg-background/85 px-6 text-center backdrop-blur-sm"
			}
		>
			<Icon
				className={
					isError
						? "size-8 text-destructive"
						: boot.phase === "awaiting-gesture"
							? "size-8 text-primary"
							: "size-8 animate-spin text-primary"
				}
				strokeWidth={1.75}
				aria-hidden="true"
			/>
			<div className="space-y-1.5">
				<p
					className={
						compact
							? "text-xs font-medium text-foreground"
							: "text-base font-medium text-foreground"
					}
				>
					{boot.title}
				</p>
				{compact ? null : (
					<p className="mx-auto max-w-sm text-sm leading-6 text-muted-foreground">
						{boot.error ?? boot.description}
					</p>
				)}
			</div>
			{isError ? (
				<Button size="sm" className="mt-1 rounded-full px-5" onClick={onRetry}>
					Tentar novamente
				</Button>
			) : null}
		</div>
	);
});
