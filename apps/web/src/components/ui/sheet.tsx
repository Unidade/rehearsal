"use client";

import { Drawer as SheetPrimitive } from "@base-ui/react/drawer";
import { X } from "lucide-react";
import {
	createContext,
	useCallback,
	useContext,
	useMemo,
	useState,
	type ComponentProps,
} from "react";
import { cn } from "@/lib/utils";

export type SheetPlacement = "left" | "right" | "bottom";
export type SheetDetent = "content" | "full";

const SHEET_DETENT_SNAP_POINT = {
	content: 0.58,
	full: 1,
} as const satisfies Record<SheetDetent, number>;

export function resolveSheetDetentSnapPoints(
	placement: SheetPlacement,
	detents: readonly SheetDetent[],
) {
	return placement === "bottom"
		? detents.map((detent) => SHEET_DETENT_SNAP_POINT[detent])
		: undefined;
}

export function resolveNextSheetDetent(
	detents: readonly SheetDetent[],
	activeDetent: SheetDetent,
) {
	const activeIndex = detents.indexOf(activeDetent);
	return detents[(activeIndex + 1) % detents.length];
}

type SheetContextValue = {
	placement: SheetPlacement;
	detents: readonly SheetDetent[];
	activeDetent: SheetDetent;
	setActiveDetent: (detent: SheetDetent) => void;
};

const SheetContext = createContext<SheetContextValue | null>(null);

type SheetProps = Omit<
	SheetPrimitive.Root.Props,
	"snapPoints" | "defaultSnapPoint"
> & {
	placement?: SheetPlacement;
	detents?: readonly SheetDetent[];
	defaultDetent?: SheetDetent;
	dismissible?: boolean;
	onDetentChange?: (detent: SheetDetent) => void;
};

function Sheet({
	placement = "left",
	detents = placement === "bottom" ? ["content", "full"] : ["full"],
	defaultDetent = detents[0] ?? "full",
	dismissible = true,
	onDetentChange,
	onOpenChange,
	children,
	...props
}: SheetProps) {
	const [activeDetent, setActiveDetentState] = useState(defaultDetent);
	const setActiveDetent = useCallback(
		(detent: SheetDetent) => {
			setActiveDetentState(detent);
			onDetentChange?.(detent);
		},
		[onDetentChange],
	);
	const context = useMemo(
		() => ({ placement, detents, activeDetent, setActiveDetent }),
		[placement, detents, activeDetent, setActiveDetent],
	);
	const snapPoints = resolveSheetDetentSnapPoints(placement, detents);

	return (
		<SheetContext.Provider value={context}>
			<SheetPrimitive.Root
				data-slot="sheet"
				swipeDirection={placement === "bottom" ? "down" : placement}
				snapPoints={snapPoints}
				snapPoint={
					placement === "bottom"
						? SHEET_DETENT_SNAP_POINT[activeDetent]
						: undefined
				}
				disablePointerDismissal={!dismissible}
				onSnapPointChange={(snapPoint) => {
					const detent = detents.find(
						(candidate) => SHEET_DETENT_SNAP_POINT[candidate] === snapPoint,
					);
					if (detent) setActiveDetent(detent);
				}}
				onOpenChange={(open, details) => {
					if (!dismissible && !open) return;
					onOpenChange?.(open, details);
				}}
				{...props}
			>
				{children}
			</SheetPrimitive.Root>
		</SheetContext.Provider>
	);
}

function SheetTrigger(props: SheetPrimitive.Trigger.Props) {
	return <SheetPrimitive.Trigger data-slot="sheet-trigger" {...props} />;
}

function SheetClose(props: SheetPrimitive.Close.Props) {
	return <SheetPrimitive.Close data-slot="sheet-close" {...props} />;
}

function SheetHandle({ className, ...props }: ComponentProps<"button">) {
	const context = useSheetContext();
	if (context.placement !== "bottom") return null;
	const nextDetent = resolveNextSheetDetent(
		context.detents,
		context.activeDetent,
	);
	return (
		<button
			type="button"
			aria-label={nextDetent === "full" ? "Expandir painel" : "Reduzir painel"}
			className={cn(
				"mx-auto flex h-8 w-16 touch-none items-center justify-center rounded-full outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
				className,
			)}
			onClick={() => nextDetent && context.setActiveDetent(nextDetent)}
			{...props}
		>
			<span className="h-1 w-9 rounded-full bg-muted-foreground/45" />
		</button>
	);
}

function SheetContent({
	className,
	backdropClassName,
	children,
	showCloseButton = true,
	onFocusCapture,
	...props
}: SheetPrimitive.Popup.Props & {
	showCloseButton?: boolean;
	backdropClassName?: string;
}) {
	const sheetContext = useSheetContext();
	const { placement } = sheetContext;
	return (
		<SheetPrimitive.Portal>
			<SheetPrimitive.Backdrop
				className={cn(
					"fixed inset-0 z-40 bg-foreground/35 opacity-[calc(1-var(--drawer-swipe-progress))] backdrop-blur-[2px] transition-opacity duration-200 data-ending-style:opacity-0 data-starting-style:opacity-0 motion-reduce:transition-none",
					backdropClassName,
				)}
			/>
			<SheetPrimitive.Viewport className="fixed inset-0 z-50 pointer-events-none">
				<SheetPrimitive.VirtualKeyboardProvider>
					<SheetPrimitive.Popup
						data-slot="sheet-content"
						data-placement={placement}
						onFocusCapture={(event) => {
							onFocusCapture?.(event);
							if (
								placement === "bottom" &&
								event.target instanceof HTMLElement &&
								event.target.matches(
									"input, textarea, select, [contenteditable='true']",
								)
							) {
								sheetContext.setActiveDetent("full");
							}
						}}
						className={cn(
							"pointer-events-auto fixed flex flex-col border-sidebar-border bg-sidebar text-sidebar-foreground shadow-[0_24px_64px_-24px_color-mix(in_oklch,var(--foreground)_30%,transparent)] outline-none transition-transform duration-[calc(320ms*var(--drawer-swipe-strength,1))] ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none",
							placement === "left" &&
								"inset-y-0 left-0 w-[min(20rem,calc(100vw-2rem))] border-r data-ending-style:-translate-x-full data-starting-style:-translate-x-full",
							placement === "right" &&
								"inset-y-0 right-0 w-[min(28rem,calc(100vw-2rem))] border-l data-ending-style:translate-x-full data-starting-style:translate-x-full",
							placement === "bottom" &&
								"inset-x-0 bottom-0 h-[min(94dvh,52rem)] rounded-t-2xl border-t pb-[max(env(safe-area-inset-bottom),var(--drawer-keyboard-inset,0px))] data-ending-style:translate-y-full data-starting-style:translate-y-full",
							className,
						)}
						{...props}
					>
						{placement === "bottom" ? <SheetHandle /> : null}
						{children}
						{showCloseButton ? (
							<SheetPrimitive.Close className="absolute right-3 top-3 inline-flex size-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-sidebar-ring/50 active:translate-y-px">
								<X className="size-4" />
								<span className="sr-only">Fechar painel</span>
							</SheetPrimitive.Close>
						) : null}
					</SheetPrimitive.Popup>
				</SheetPrimitive.VirtualKeyboardProvider>
			</SheetPrimitive.Viewport>
		</SheetPrimitive.Portal>
	);
}

function SheetTitle(props: SheetPrimitive.Title.Props) {
	return <SheetPrimitive.Title data-slot="sheet-title" {...props} />;
}

function SheetDescription(props: SheetPrimitive.Description.Props) {
	return (
		<SheetPrimitive.Description data-slot="sheet-description" {...props} />
	);
}

function useSheetContext() {
	const context = useContext(SheetContext);
	if (!context)
		throw new Error("Sheet components must be rendered inside Sheet");
	return context;
}

export {
	Sheet,
	SheetClose,
	SheetContent,
	SheetDescription,
	SheetHandle,
	SheetTitle,
	SheetTrigger,
};
