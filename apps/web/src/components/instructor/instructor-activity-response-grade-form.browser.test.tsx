import { SUBMISSION_JUDGMENT } from "@rehearsal/shared";
import { describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-react";

import { InstructorActivityResponseGradeForm } from "./instructor-activity-response-grade-form";

describe("InstructorActivityResponseGradeForm", () => {
	it("names both controls and submits the judgment and comment", async () => {
		const onValues = vi.fn();
		const screen = await render(
			<InstructorActivityResponseGradeForm
				defaultJudgment={SUBMISSION_JUDGMENT.PARTIAL}
				defaultMessage="Faltou o prazo."
				saving={false}
				onSubmit={(event) => {
					event.preventDefault();
					onValues(Object.fromEntries(new FormData(event.currentTarget)));
				}}
			/>,
		);

		const judgment = screen.getByRole("combobox", { name: "Avaliação" });
		const message = screen.getByRole("textbox", {
			name: "Comentário para o estudante",
		});
		await expect.element(judgment).toHaveValue(SUBMISSION_JUDGMENT.PARTIAL);
		await expect.element(message).toHaveValue("Faltou o prazo.");

		await judgment.selectOptions("Correta");
		await message.fill("Boa priorização.");
		await screen.getByRole("button", { name: "Avaliar" }).click();

		expect(onValues).toHaveBeenCalledWith({
			judgment: SUBMISSION_JUDGMENT.CORRECT,
			message: "Boa priorização.",
		});
	});

	it("blocks a second submit while saving", async () => {
		const screen = await render(
			<InstructorActivityResponseGradeForm
				defaultJudgment={SUBMISSION_JUDGMENT.CORRECT}
				defaultMessage=""
				saving
				onSubmit={(event) => event.preventDefault()}
			/>,
		);

		await expect
			.element(screen.getByRole("button", { name: "Salvando..." }))
			.toBeDisabled();
	});
});
