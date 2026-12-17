import { Field as FieldPrimitive } from "@base-ui/react/field";
import type * as React from "react";

import { cn } from "@/lib/utils";

/**
 * A native textarea rendered through Base UI's field control, so inside a
 * `Field` it is labelled and described like `Input`.
 */
function Textarea({
	className,
	...props
}: React.ComponentProps<"textarea"> & {
	onValueChange?: (value: string) => void;
}) {
	return (
		<FieldPrimitive.Control
			render={<textarea />}
			data-slot="textarea"
			className={cn(
				"flex field-sizing-content min-h-16 w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-base transition-colors outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:bg-input/50 disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 md:text-sm dark:bg-input/30 dark:disabled:bg-input/80 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40",
				className,
			)}
			// The control renders the textarea above, so its native props and
			// events are the textarea's own.
			{...(props as FieldPrimitive.Control.Props)}
		/>
	);
}

export { Textarea };
