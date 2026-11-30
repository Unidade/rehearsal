import type { ComponentProps } from "react";
import { useRef } from "react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

type NativePicker = HTMLInputElement & { showPicker?: () => void };

/**
 * A `datetime-local` field that opens its picker from anywhere in the control,
 * not only from the calendar glyph, and keeps the idle `dd/mm/aaaa --:--`
 * preview compact instead of letting it sprawl across the field.
 */
export function DateTimeInput({
	className,
	onClick,
	onKeyDown,
	...props
}: Omit<ComponentProps<"input">, "type">) {
	const inputRef = useRef<HTMLInputElement>(null);

	/**
	 * `showPicker` throws when it is not driven by a user gesture and is absent
	 * on older engines; either way the field still types and edits by hand.
	 */
	function openPicker() {
		const input = inputRef.current as NativePicker | null;
		try {
			input?.showPicker?.();
		} catch {
			/* the field stays keyboard-editable */
		}
	}

	return (
		<Input
			ref={inputRef}
			type="datetime-local"
			onClick={(event) => {
				onClick?.(event);
				openPicker();
			}}
			onKeyDown={(event) => {
				onKeyDown?.(event);
				/* Keyboard parity with the click, without hijacking segment typing. */
				if (event.key === "Enter" && event.altKey) openPicker();
			}}
			className={cn(
				"cursor-pointer tabular-nums tracking-tight [&::-webkit-calendar-picker-indicator]:cursor-pointer [&::-webkit-datetime-edit]:p-0 [&::-webkit-datetime-edit-fields-wrapper]:p-0 [&::-webkit-datetime-edit-day-field]:px-px [&::-webkit-datetime-edit-hour-field]:px-px [&::-webkit-datetime-edit-minute-field]:px-px [&::-webkit-datetime-edit-month-field]:px-px [&::-webkit-datetime-edit-year-field]:px-px [&::-webkit-datetime-edit-text]:px-0",
				className,
			)}
			{...props}
		/>
	);
}
