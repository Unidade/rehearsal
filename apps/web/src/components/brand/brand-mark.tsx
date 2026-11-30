import { cn } from "@/lib/utils";

/**
 * `rehearsal_mark.png` is the logo mark lifted off the light lockup with a
 * transparent background, so it sits directly on any surface — no chip, no crop.
 */
export function BrandMark({
	className,
	size = "md",
}: {
	className?: string;
	size?: "sm" | "md";
}) {
	return (
		<img
			src="/brand/rehearsal_mark.png"
			alt=""
			aria-hidden="true"
			className={cn(
				"shrink-0 object-contain",
				size === "sm" ? "size-7" : "size-9",
				className,
			)}
		/>
	);
}

export function BrandLockup({
	className,
	subtitle,
}: {
	className?: string;
	subtitle?: string;
}) {
	return (
		<span className={cn("flex items-center gap-2.5", className)}>
			<BrandMark />
			<span className="flex flex-col leading-tight">
				<span className="text-[0.95rem] font-semibold tracking-tight text-foreground">
					Rehearsal
				</span>
				{subtitle ? (
					<span className="text-[0.7rem] font-medium text-muted-foreground">
						{subtitle}
					</span>
				) : null}
			</span>
		</span>
	);
}
