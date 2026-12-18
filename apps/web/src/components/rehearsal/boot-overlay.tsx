import { AlertTriangle, Hand, Loader2, Plug } from "lucide-react";
import { memo } from "react";
import { Button } from "@/components/ui/button";
import type { RehearsalBootState } from "@/hooks/useRehearsalBoot";
import { cn } from "@/lib/utils";

export const RehearsalBootOverlay = memo(function RehearsalBootOverlay({
	boot,
	onRetry,
	compact = false,
}: {
	boot: RehearsalBootState;
	onRetry: () => void;
	/** Inside the live card: the icon and title only, in a row below `lg`. */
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
					? "absolute inset-0 z-20 flex items-center justify-center gap-3 bg-background/85 px-4 text-center backdrop-blur-sm lg:flex-col lg:gap-2 lg:px-3"
					: "absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 bg-background/85 px-6 text-center backdrop-blur-sm lg:gap-4"
			}
		>
			<Icon
				className={cn(
					"shrink-0",
					compact ? "size-5 lg:size-8" : "size-6 lg:size-8",
					isError ? "text-destructive" : "text-primary",
					!isError && boot.phase !== "awaiting-gesture" && "animate-spin",
				)}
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
				<Button
					size="sm"
					className={cn("shrink-0 rounded-full px-5", !compact && "mt-1")}
					onClick={onRetry}
				>
					Tentar novamente
				</Button>
			) : null}
		</div>
	);
});
