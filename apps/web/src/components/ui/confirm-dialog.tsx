"use client";

import { AlertDialog } from "@base-ui/react/alert-dialog";
import type { FormEvent, ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * A modal confirmation for a destructive step. It replaces `window.confirm`,
 * which Chrome may suppress — answering `false` and dropping the click without
 * telling anyone.
 */
export function ConfirmDialog({
	open,
	onOpenChange,
	title,
	description,
	confirmLabel,
	cancelLabel = "Cancelar",
	destructive = true,
	pending = false,
	pendingLabel = "Salvando...",
	onConfirm,
	children,
	asForm = false,
	error,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	title: string;
	description: ReactNode;
	confirmLabel: string;
	cancelLabel?: string;
	destructive?: boolean;
	pending?: boolean;
	pendingLabel?: string;
	onConfirm: () => void;
	/** Extra detail rendered between the description and the actions. */
	children?: ReactNode;
	/**
	 * Wraps the body in a form so a field inside `children` confirms on Enter
	 * and browser validation runs before `onConfirm`.
	 */
	asForm?: boolean;
	/** A failure from the confirmed action, shown without closing the dialog. */
	error?: string | null;
}) {
	return (
		<AlertDialog.Root
			open={open}
			onOpenChange={(next) => {
				if (pending && !next) return;
				onOpenChange(next);
			}}
		>
			<AlertDialog.Portal>
				<AlertDialog.Backdrop className="fixed inset-0 z-40 bg-foreground/35 backdrop-blur-[2px] transition-opacity duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0 motion-reduce:transition-none" />
				<AlertDialog.Popup
					className={cn(
						"fixed left-1/2 top-1/2 z-50 w-[min(28rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-border bg-card p-6 text-left shadow-[0_24px_64px_-24px_color-mix(in_oklch,var(--foreground)_30%,transparent)] outline-none",
						"transition-[opacity,transform] duration-150 data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0 motion-reduce:transition-none",
					)}
				>
					<AlertDialog.Title className="font-slab text-lg font-semibold tracking-tight">
						{title}
					</AlertDialog.Title>
					<AlertDialog.Description className="mt-2 text-sm leading-6 text-muted-foreground">
						{description}
					</AlertDialog.Description>
					<Body
						asForm={asForm}
						onSubmit={(event) => {
							event.preventDefault();
							onConfirm();
						}}
					>
						{children}
						{error ? (
							<p role="alert" className="mt-4 text-xs text-destructive">
								{error}
							</p>
						) : null}
						<div className="mt-6 flex justify-end gap-2">
							<Button
								type="button"
								size="sm"
								variant="outline"
								disabled={pending}
								onClick={() => onOpenChange(false)}
							>
								{cancelLabel}
							</Button>
							<Button
								type={asForm ? "submit" : "button"}
								size="sm"
								variant={destructive ? "destructive" : "default"}
								disabled={pending}
								onClick={asForm ? undefined : onConfirm}
							>
								{pending ? pendingLabel : confirmLabel}
							</Button>
						</div>
					</Body>
				</AlertDialog.Popup>
			</AlertDialog.Portal>
		</AlertDialog.Root>
	);
}

function Body({
	asForm,
	onSubmit,
	children,
}: {
	asForm: boolean;
	onSubmit: (event: FormEvent<HTMLFormElement>) => void;
	children: ReactNode;
}) {
	return asForm ? <form onSubmit={onSubmit}>{children}</form> : children;
}
