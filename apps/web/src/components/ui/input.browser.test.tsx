import { describe, expect, it } from "vitest";
import { render } from "vitest-browser-react";

import { Input } from "@/components/ui/input";

describe("Input", () => {
	it("takes its accessible name from a label and accepts typing", async () => {
		const screen = await render(
			<>
				<label htmlFor="room-name">Nome da sala</label>
				<Input id="room-name" name="roomName" />
			</>,
		);

		const input = screen.getByRole("textbox", { name: "Nome da sala" });
		await input.fill("Sala 1");

		await expect.element(input).toHaveValue("Sala 1");
		await expect.element(input).toHaveAttribute("name", "roomName");
	});
});
