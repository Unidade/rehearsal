import type * as React from "react";

import {
	Field,
	FieldDescription,
	FieldError,
	FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

/**
 * The parts every labelled text field shares. The caller owns validation:
 * `error` marks the control invalid and is shown under the description until
 * the caller clears it. `required` stays a native attribute.
 */
type TextFieldFrameProps = {
	label: React.ReactNode;
	description?: React.ReactNode;
	error?: React.ReactNode;
	/** Classes for the field wrapper; `className` styles the control. */
	fieldClassName?: string;
};

function TextFieldFrame({
	label,
	description,
	error,
	fieldClassName,
	disabled,
	children,
}: TextFieldFrameProps & {
	disabled?: boolean;
	children: React.ReactNode;
}) {
	const invalid = hasFieldError(error);
	return (
		<Field className={fieldClassName} invalid={invalid} disabled={disabled}>
			<FieldLabel>{label}</FieldLabel>
			{children}
			{description ? <FieldDescription>{description}</FieldDescription> : null}
			{invalid ? <FieldError>{error}</FieldError> : null}
		</Field>
	);
}

function hasFieldError(error: React.ReactNode) {
	return (
		error !== undefined && error !== null && error !== false && error !== ""
	);
}

type TextFieldProps = TextFieldFrameProps &
	Omit<React.ComponentProps<typeof Input>, keyof TextFieldFrameProps>;

/** A labelled `Input`. Every other prop, ref and event goes to the input. */
function TextField({
	label,
	description,
	error,
	fieldClassName,
	...inputProps
}: TextFieldProps) {
	return (
		<TextFieldFrame
			label={label}
			description={description}
			error={error}
			fieldClassName={fieldClassName}
			disabled={inputProps.disabled}
		>
			<Input {...inputProps} />
		</TextFieldFrame>
	);
}

type TextareaFieldProps = TextFieldFrameProps &
	Omit<React.ComponentProps<typeof Textarea>, keyof TextFieldFrameProps>;

/** A labelled `Textarea`. Every other prop, ref and event goes to the textarea. */
function TextareaField({
	label,
	description,
	error,
	fieldClassName,
	...textareaProps
}: TextareaFieldProps) {
	return (
		<TextFieldFrame
			label={label}
			description={description}
			error={error}
			fieldClassName={fieldClassName}
			disabled={textareaProps.disabled}
		>
			<Textarea {...textareaProps} />
		</TextFieldFrame>
	);
}

export type { TextareaFieldProps, TextFieldProps };
export { TextareaField, TextField };
