import { describe, expect, it } from "vitest";
import { render } from "vitest-browser-react";

import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { InstructorRoomDraftField } from "./instructor-room-draft-fields";

describe("InstructorRoomDraftField", () => {
	it("labels and describes a control nested in an adornment wrapper", async () => {
		const screen = await render(
			<InstructorRoomDraftField
				label="Prazo final"
				hint="Fuso horário: America/Sao_Paulo."
			>
				<div className="relative">
					<Input name="dueAt" type="datetime-local" aria-required />
				</div>
			</InstructorRoomDraftField>,
		);

		const input = screen.getByLabelText("Prazo final");
		await expect.element(input).toHaveAttribute("name", "dueAt");
		await expect
			.element(input)
			.toHaveAccessibleDescription("Fuso horário: America/Sao_Paulo.");
	});

	it("keeps help beside the label without renaming the control", async () => {
		const screen = await render(
			<InstructorRoomDraftField
				label="Contexto, objetivos e limites"
				help="É o roteiro que a IA segue a cada resposta."
			>
				<Textarea name="systemPrompt" />
			</InstructorRoomDraftField>,
		);

		await expect
			.element(
				screen.getByRole("textbox", { name: "Contexto, objetivos e limites" }),
			)
			.toHaveAttribute("name", "systemPrompt");
		await expect
			.element(
				screen.getByRole("button", {
					name: "Ajuda: Contexto, objetivos e limites",
				}),
			)
			.toBeVisible();
	});
});
