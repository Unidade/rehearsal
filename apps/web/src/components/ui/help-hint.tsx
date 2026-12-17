import { Popover } from "@base-ui/react/popover";
import { CircleQuestionMark } from "lucide-react";
import { type ReactNode, useId, useState } from "react";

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
