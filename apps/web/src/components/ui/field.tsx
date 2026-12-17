import { Field as FieldPrimitive } from "@base-ui/react/field";
import type { ReactNode } from "react";

import { HelpHint } from "@/components/ui/help-hint";
import { cn } from "@/lib/utils";

type FieldProps = Omit<FieldPrimitive.Root.Props, "children" | "invalid"> & {
	label: string;
	/** Keeps the label for assistive technology only, in compact rows. */
	hideLabel?: boolean;
	/** What the label cannot say on its own, in a popover beside it. */
	help?: ReactNode;
	description?: ReactNode;
	/** The caller's message. While set, the control is invalid and described by it. */
	error?: ReactNode;
	/** One `Input`, `Textarea` or `NativeSelect`. */
	children: ReactNode;
};

/**
 * A labelled control over Base UI Field. The control gets a generated id unless
 * it passes one, and an `aria-describedby` that lists its own ids, then the
 * description, then the error. `disabled` here disables the control and dims
 * the label.
 */
function Field({
	label,
	hideLabel = false,
	help,
	description,
	error,
	className,
	children,
	...props
}: FieldProps) {
	const invalid = error != null && error !== false && error !== "";
	return (
		<FieldPrimitive.Root
			{...props}
			invalid={invalid}
			data-slot="field"
			className={cn("group/field flex min-w-0 flex-col gap-2", className)}
		>
			<div className={cn("flex items-center gap-1", hideLabel && "sr-only")}>
				<FieldPrimitive.Label className="text-sm font-medium group-data-disabled/field:opacity-50">
					{label}
				</FieldPrimitive.Label>
				{help ? <HelpHint topic={label}>{help}</HelpHint> : null}
			</div>
			{children}
			{description ? (
				<FieldPrimitive.Description className="text-xs leading-5 text-muted-foreground">
					{description}
				</FieldPrimitive.Description>
			) : null}
			{/* `match` shows the caller's message, never the browser's unlocalized one. */}
			{invalid ? (
				<FieldPrimitive.Error
					match
					className="text-xs leading-5 text-destructive"
				>
					{error}
				</FieldPrimitive.Error>
			) : null}
		</FieldPrimitive.Root>
	);
}

export { Field };
