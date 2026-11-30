import * as ResizablePrimitive from "react-resizable-panels";

import { cn } from "@/lib/utils";

/**
 * Thin wrappers over `react-resizable-panels` v4.
 *
 * v4 notes that bite when porting v2/shadcn markup:
 * - The Group owns `display`, `flex-direction`, `flex-wrap` and `overflow`;
 *   there is no point (and no effect) in setting them from a class.
 * - Numeric `defaultSize`/`minSize`/`maxSize` are **pixels**. Percentages must
 *   be strings (`"35%"`).
 * - A Separator reports the axis it can be dragged along, so in a *horizontal*
 *   group it is `aria-orientation="vertical"` — the inverse of v2.
 * - Separator state lives on `data-separator`
 *   (`inactive | hover | active | focus | disabled`).
 */
function ResizablePanelGroup({
	className,
	...props
}: ResizablePrimitive.GroupProps) {
	return (
		<ResizablePrimitive.Group
			data-slot="resizable-panel-group"
			className={cn("h-full w-full", className)}
			{...props}
		/>
	);
}

function ResizablePanel({
	className,
	...props
}: ResizablePrimitive.PanelProps) {
	return (
		<ResizablePrimitive.Panel
			data-slot="resizable-panel"
			className={cn("h-full min-h-0 overflow-hidden", className)}
			{...props}
		/>
	);
}

function ResizableHandle({
	withHandle,
	className,
	...props
}: ResizablePrimitive.SeparatorProps & {
	withHandle?: boolean;
}) {
	return (
		<ResizablePrimitive.Separator
			data-slot="resizable-handle"
			className={cn(
				"relative flex items-center justify-center bg-border transition-colors",
				// Hit area is widened with a pseudo-element so the visible line stays thin.
				"after:absolute after:z-10",
				// Vertical separator (horizontal group).
				"aria-[orientation=vertical]:w-px aria-[orientation=vertical]:cursor-col-resize aria-[orientation=vertical]:after:inset-y-0 aria-[orientation=vertical]:after:left-1/2 aria-[orientation=vertical]:after:w-3 aria-[orientation=vertical]:after:-translate-x-1/2",
				// Horizontal separator (vertical group).
				"aria-[orientation=horizontal]:h-px aria-[orientation=horizontal]:w-full aria-[orientation=horizontal]:cursor-row-resize aria-[orientation=horizontal]:after:inset-x-0 aria-[orientation=horizontal]:after:top-1/2 aria-[orientation=horizontal]:after:h-3 aria-[orientation=horizontal]:after:-translate-y-1/2",
				"data-[separator=hover]:bg-primary/50 data-[separator=active]:bg-primary",
				"focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-hidden",
				"[&[aria-orientation=horizontal]>div]:rotate-90",
				className,
			)}
			{...props}
		>
			{withHandle && (
				<div className="z-20 flex h-6 w-1 shrink-0 rounded-lg bg-border" />
			)}
		</ResizablePrimitive.Separator>
	);
}

export { ResizableHandle, ResizablePanel, ResizablePanelGroup };
