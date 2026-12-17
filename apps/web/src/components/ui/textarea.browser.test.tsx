import { useState } from "react";
import { describe, expect, it } from "vitest";
import { render } from "vitest-browser-react";

import { Textarea } from "@/components/ui/textarea";

/** A standalone use outside any Field, as Activity answers render today. */
function ControlledAnswer() {
	const [answer, setAnswer] = useState("");
	return (
		<>
			<Textarea
				aria-label="Resposta"
				value={answer}
				onChange={(event) => setAnswer(event.currentTarget.value.toUpperCase())}
			/>
			<output>{answer}</output>
		</>
	);
}

describe("Textarea", () => {
	it("stays a controlled native textarea outside a field", async () => {
		const screen = await render(<ControlledAnswer />);

		const textarea = screen.getByRole("textbox", { name: "Resposta" });
		await textarea.fill("prioridade");

		await expect.element(textarea).toHaveValue("PRIORIDADE");
		await expect
			.element(screen.getByRole("status"))
			.toHaveTextContent("PRIORIDADE");
		expect(textarea.element().tagName).toBe("TEXTAREA");
	});
});
