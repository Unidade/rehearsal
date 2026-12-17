import { Field as FieldPrimitive } from "@base-ui/react/field";
import type * as React from "react";

import { cn } from "@/lib/utils";

/**
 * Base UI Field parts with the app's tokens. The root generates the control
 * id, points the label at it and adds every rendered description and error to
 * the control's `aria-describedby`, after any ids the caller passes. Any Base
 * UI control works inside it: `Input`, `Textarea` and `NativeSelect` here.
 *
 * Pass `invalid` when the caller has decided the value is wrong, and render
 * `FieldError` with the message only while it applies.
 */
function Field({ className, ...props }: FieldPrimitive.Root.Props) {
	return (
		<FieldPrimitive.Root
			data-slot="field"
			className={cn("group/field flex min-w-0 flex-col gap-2", className)}
			{...props}
		/>
	);
}

function FieldLabel({ className, ...props }: FieldPrimitive.Label.Props) {
	return (
		<FieldPrimitive.Label
			data-slot="field-label"
			className={cn(
				"block text-sm font-medium group-data-disabled/field:opacity-50",
				className,
			)}
			{...props}
		/>
	);
}

function FieldDescription({
	className,
	...props
}: FieldPrimitive.Description.Props) {
	return (
		<FieldPrimitive.Description
			data-slot="field-description"
			className={cn("text-xs leading-5 text-muted-foreground", className)}
			{...props}
		/>
	);
}

/**
 * Shows the caller's message whenever it is rendered, so the caller alone
 * decides when an error applies. Without children it would fall back to the
 * browser's validation message, which is not localized with the app.
 */
function FieldError({
	className,
	children,
	...props
}: Omit<FieldPrimitive.Error.Props, "match" | "children"> & {
	children: React.ReactNode;
}) {
	return (
		<FieldPrimitive.Error
			data-slot="field-error"
			match
			className={cn("text-xs leading-5 text-destructive", className)}
			{...props}
		>
			{children}
		</FieldPrimitive.Error>
	);
}

export { Field, FieldDescription, FieldError, FieldLabel };
