import { useId } from "react";
import { cn } from "@/lib/utils";

/** Layout primitives shared by the Instructor Room draft sections. */

export function BehaviorPresetButton({
	title,
	description,
	selected,
	onClick,
}: {
	title: string;
	description: string;
	selected: boolean;
	onClick: () => void;
}) {
	return (
		<button
			type="button"
			aria-pressed={selected}
			onClick={onClick}
			className={cn(
				"flex flex-col items-start justify-start rounded-xl border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/40",
				selected
					? "border-foreground bg-background"
					: "border-border bg-background/50 hover:bg-background",
			)}
		>
			<strong className="block text-sm font-medium">{title}</strong>
			<span className="mt-1 block text-xs leading-5 text-muted-foreground">
				{description}
			</span>
		</button>
	);
}

export function Field({
	label,
	hint,
	children,
}: {
	label: string;
	hint?: string;
	children: (id: string) => React.ReactNode;
}) {
	const id = useId();
	return (
		<div className="space-y-2">
			<label htmlFor={id} className="block text-sm font-medium">
				{label}
			</label>
			{children(id)}
			{hint ? (
				<p className="text-xs leading-5 text-muted-foreground">{hint}</p>
			) : null}
		</div>
	);
}
