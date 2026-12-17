import {
	type ActivityResponseJudgment,
	SUBMISSION_JUDGMENT,
} from "@rehearsal/shared";
import type { FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
	NativeSelect,
	NativeSelectOption,
} from "@/components/ui/native-select";

export const INSTRUCTOR_ACTIVITY_RESPONSE_JUDGMENT_LABEL = {
	[SUBMISSION_JUDGMENT.CORRECT]: "Correta",
	[SUBMISSION_JUDGMENT.PARTIAL]: "Parcial",
	[SUBMISSION_JUDGMENT.INCORRECT]: "Incorreta",
} satisfies Record<ActivityResponseJudgment, string>;

/**
 * The compact row that grades one free-text Activity Response. It submits
 * `judgment` and `message` form values; the caller sends them. Labels are
 * visually hidden so the row stays one line beside the answer.
 */
export function InstructorActivityResponseGradeForm({
	defaultJudgment,
	defaultMessage,
	saving,
	onSubmit,
}: {
	defaultJudgment: ActivityResponseJudgment;
	defaultMessage: string;
	saving: boolean;
	onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
	return (
		<form onSubmit={onSubmit} className="flex flex-wrap items-center gap-2">
			<Field className="w-auto">
				<FieldLabel className="sr-only">Avaliação</FieldLabel>
				<NativeSelect name="judgment" defaultValue={defaultJudgment} size="sm">
					{Object.entries(INSTRUCTOR_ACTIVITY_RESPONSE_JUDGMENT_LABEL).map(
						([value, label]) => (
							<NativeSelectOption key={value} value={value}>
								{label}
							</NativeSelectOption>
						),
					)}
				</NativeSelect>
			</Field>
			<Field className="min-w-40 flex-1">
				<FieldLabel className="sr-only">Comentário para o estudante</FieldLabel>
				<Input
					name="message"
					defaultValue={defaultMessage}
					placeholder="Comentário para o estudante"
					className="h-7 text-xs md:text-xs"
				/>
			</Field>
			<Button type="submit" size="sm" variant="outline" disabled={saving}>
				{saving ? "Salvando..." : "Avaliar"}
			</Button>
		</form>
	);
}
