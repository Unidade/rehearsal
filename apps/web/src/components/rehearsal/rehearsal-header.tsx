import { Link } from "@tanstack/react-router";
import type { RehearsalLifecycleState } from "@rehearsal/shared";
import { ArrowLeft, Volume2, VolumeX } from "lucide-react";
import { memo, useEffect, useRef, useState, type ReactNode } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { cn } from "@/lib/utils";
import { useAudioStore } from "@/stores/audio-store";
import { RehearsalTimer } from "./rehearsal-timer";

export const RehearsalHeader = memo(function RehearsalHeader({
	roomName,
	stakeholderName,
	actions,
	lifecycleState,
	isSceneLoading,
}: {
	roomName: string | null;
	stakeholderName: string | null;
	actions?: ReactNode;
	lifecycleState: RehearsalLifecycleState;
	isSceneLoading?: boolean;
}) {
	return (
		<header className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-border bg-card px-4 py-2 sm:h-14 sm:flex-nowrap sm:py-0">
			<div className="flex min-w-0 flex-1 items-center gap-3">
				<Link
					to="/student"
					aria-label="Voltar para minhas rehearsals"
					className={cn(
						buttonVariants({ variant: "ghost", size: "icon" }),
						"size-8 shrink-0",
					)}
				>
					<ArrowLeft className="size-4" />
				</Link>
				<div className="min-w-0">
					<p className="truncate text-sm font-semibold leading-tight">
						{roomName ?? "Rehearsal"}
					</p>
					{stakeholderName ? (
						<p className="truncate text-[11px] leading-tight text-muted-foreground">
							{stakeholderName} · Stakeholder Simulado
						</p>
					) : null}
				</div>
			</div>

			{/*
			 * Actions sit to the right of the clock: Activities is where the
			 * Student goes *after* reading the time left, so the countdown stays
			 * the anchor and the switch reads as what follows from it. On phones
			 * the switch takes its own full-width row, where the thumb reaches it.
			 */}
			<div className="flex items-center gap-2">
				<OutputVolumeControl />
				<div className="flex items-center gap-3 rounded-full border border-border/40 bg-secondary/50 px-2.5 py-1 md:px-3 md:py-1.5">
					<RehearsalTimer
						lifecycleState={lifecycleState}
						isSceneLoading={isSceneLoading}
					/>
				</div>
			</div>
			{actions ? (
				<div className="order-last w-full sm:order-none sm:w-auto [&_[role=tablist]]:w-full sm:[&_[role=tablist]]:w-auto">
					{actions}
				</div>
			) : null}
		</header>
	);
});

const OutputVolumeControl = memo(function OutputVolumeControl() {
	const outputVolume = useAudioStore((s) => s.outputVolume);
	const setOutputVolume = useAudioStore((s) => s.setOutputVolume);
	const toggleRehearsalOutputMute = useAudioStore(
		(s) => s.toggleRehearsalOutputMute,
	);

	const percentValue = Math.max(0, Math.min(100, outputVolume * 100));
	const isSilent = outputVolume === 0;
	const [draftPercent, setDraftPercent] = useState(percentValue);
	const draggingRef = useRef(false);

	useEffect(() => {
		if (!draggingRef.current) setDraftPercent(percentValue);
	}, [percentValue]);

	const commit = (next: number | readonly number[], dragging: boolean) => {
		draggingRef.current = dragging;
		const raw = (Array.isArray(next) ? next[0] : next) ?? 0;
		const clamped = Math.max(0, Math.min(100, raw));
		setDraftPercent(clamped);
		setOutputVolume(clamped / 100);
	};

	return (
		<div className="flex items-center gap-1 rounded-full border border-border/40 bg-secondary/50 p-0.5 sm:gap-2 sm:px-2">
			<Button
				type="button"
				variant="ghost"
				size="icon"
				className="size-7 rounded-full"
				onClick={toggleRehearsalOutputMute}
				aria-label={
					isSilent
						? "Ativar áudio da Rehearsal"
						: "Silenciar áudio da Rehearsal"
				}
				aria-pressed={isSilent}
				title={isSilent ? "Ativar áudio" : "Silenciar áudio"}
			>
				{isSilent ? (
					<VolumeX className="size-4" />
				) : (
					<Volume2 className="size-4" />
				)}
			</Button>
			<div className="hidden w-20 shrink-0 py-2 sm:block">
				<Slider
					aria-label="Volume de saída"
					min={0}
					max={100}
					step={1}
					value={[draftPercent]}
					onValueChange={(next) => commit(next, true)}
					onValueCommitted={(next) => commit(next, false)}
					className="w-full"
				/>
			</div>
		</div>
	);
});
