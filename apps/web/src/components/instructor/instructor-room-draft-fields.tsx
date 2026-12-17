import { Popover } from "@base-ui/react/popover";
import { CircleQuestionMark } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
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

/**
 * A help icon for what a label cannot say on its own. It opens on hover, focus
 * or tap: Base UI recommends a popover over a tooltip here, because tooltips
 * never open on touch screens.
 */
export function HelpHint({
	topic,
	children,
}: {
	topic: string;
	children: ReactNode;
}) {
	const triggerId = useId();
	const [popover] = useState(() => Popover.createHandle());

	return (
		<Popover.Root handle={popover}>
			<Popover.Trigger
				id={triggerId}
				handle={popover}
				openOnHover
				delay={150}
				onFocus={(event) => {
					if (event.currentTarget.matches(":focus-visible")) {
						popover.open(triggerId);
					}
				}}
				aria-label={`Ajuda: ${topic}`}
				className="inline-flex size-6 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/40"
			>
				<CircleQuestionMark className="size-3.5" aria-hidden />
			</Popover.Trigger>
			<Popover.Portal>
				<Popover.Positioner side="top" sideOffset={6} className="z-50">
					<Popover.Popup
						initialFocus={false}
						aria-label={topic}
						className="max-w-xs origin-(--transform-origin) rounded-lg border border-border bg-popover px-3 py-2 text-popover-foreground shadow-md outline-none transition-[scale,opacity] duration-100 data-ending-style:scale-[0.98] data-ending-style:opacity-0 data-starting-style:scale-[0.98] data-starting-style:opacity-0"
					>
						<Popover.Description className="text-xs leading-5">
							{children}
						</Popover.Description>
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}

/** A label with its input; `hint` stays visible, `help` sits behind an icon. */
export function Field({
	label,
	hint,
	help,
	children,
}: {
	label: string;
	hint?: string;
	help?: ReactNode;
	children: (id: string) => ReactNode;
}) {
	const id = useId();
	return (
		<div className="space-y-2">
			<div className="flex items-center gap-1">
				<label htmlFor={id} className="block text-sm font-medium">
					{label}
				</label>
				{help ? <HelpHint topic={label}>{help}</HelpHint> : null}
			</div>
			{children(id)}
			{hint ? (
				<p className="text-xs leading-5 text-muted-foreground">{hint}</p>
			) : null}
		</div>
	);
}
