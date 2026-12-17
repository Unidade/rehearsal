import { createRef, useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-react";

import { TextareaField, TextField } from "@/components/shared/text-field";

/** A caller that validates on submit and clears its error on change. */
function RoomNameForm() {
	const [name, setName] = useState("");
	const [error, setError] = useState<string>();
	return (
		<form
			onSubmit={(event) => {
				event.preventDefault();
				setError(name ? undefined : "Informe o nome da sala.");
			}}
		>
			<TextField
				name="roomName"
				label="Nome da sala"
				description="Visível para os estudantes."
				error={error}
				value={name}
				onChange={(event) => {
					setName(event.currentTarget.value);
					setError(undefined);
				}}
			/>
			<button type="submit">Salvar</button>
		</form>
	);
}

/** Submits its fields' values to `onValues`. */
function ValuesForm({
	onValues,
	children,
}: {
	onValues: (values: Record<string, FormDataEntryValue>) => void;
	children: React.ReactNode;
}) {
	return (
		<form
			onSubmit={(event) => {
				event.preventDefault();
				onValues(Object.fromEntries(new FormData(event.currentTarget)));
			}}
		>
			{children}
			<button type="submit">Salvar</button>
		</form>
	);
}

describe("TextField", () => {
	it("names the input by its label and describes it with the visible hint", async () => {
		const screen = await render(
			<TextField
				name="roomName"
				label="Nome da sala"
				description="Visível para os estudantes."
			/>,
		);

		const input = screen.getByRole("textbox", { name: "Nome da sala" });
		await expect
			.element(input)
			.toHaveAccessibleDescription("Visível para os estudantes.");
		await expect.element(input).not.toBeInvalid();
	});

	it("generates distinct ids when the same form renders twice", async () => {
		const form = (
			<form>
				<TextField name="title" label="Título" description="Curto." />
			</form>
		);
		const screen = await render(
			<>
				{form}
				{form}
			</>,
		);

		const [first, second] = screen
			.getByRole("textbox", { name: "Título" })
			.elements();
		expect(first.id).not.toBe("");
		expect(first.id).not.toBe(second.id);
		expect(first.getAttribute("aria-describedby")).not.toBe(
			second.getAttribute("aria-describedby"),
		);
	});

	it("keeps a caller id and merges caller description ids", async () => {
		const screen = await render(
			<>
				<p id="room-rules">Use até 80 caracteres.</p>
				<TextField
					id="room-name"
					label="Nome da sala"
					description="Visível para os estudantes."
					aria-describedby="room-rules"
				/>
			</>,
		);

		const input = screen.getByRole("textbox", { name: "Nome da sala" });
		await expect.element(input).toHaveAttribute("id", "room-name");
		await expect
			.element(input)
			.toHaveAccessibleDescription(
				"Use até 80 caracteres. Visível para os estudantes.",
			);
	});

	it("describes the control with a caller error until the caller clears it", async () => {
		const screen = await render(<RoomNameForm />);
		const input = screen.getByRole("textbox", { name: "Nome da sala" });

		await screen.getByRole("button", { name: "Salvar" }).click();

		await expect.element(input).toBeInvalid();
		await expect
			.element(input)
			.toHaveAccessibleDescription(
				"Visível para os estudantes. Informe o nome da sala.",
			);

		await input.fill("Sala 1");

		await expect.element(input).not.toBeInvalid();
		await expect
			.element(input)
			.toHaveAccessibleDescription("Visível para os estudantes.");
		await expect
			.element(screen.getByText("Informe o nome da sala."))
			.not.toBeInTheDocument();
	});

	it("forwards refs, native attributes and events, and submits its value", async () => {
		const ref = createRef<HTMLInputElement>();
		const onBlur = vi.fn();
		const onValues = vi.fn();
		const screen = await render(
			<ValuesForm onValues={onValues}>
				<TextField
					ref={ref}
					name="minutes"
					label="Duração"
					type="number"
					min={1}
					required
					defaultValue="15"
					onBlur={onBlur}
				/>
			</ValuesForm>,
		);

		const input = screen.getByRole("spinbutton", { name: "Duração" });
		await expect.element(input).toBeRequired();
		expect(ref.current).toBe(input.element());

		await input.fill("20");
		await screen.getByRole("button", { name: "Salvar" }).click();

		expect(onBlur).toHaveBeenCalled();
		expect(onValues).toHaveBeenCalledWith({ minutes: "20" });
	});

	it("disables the input with the field", async () => {
		const screen = await render(<TextField label="Nome da sala" disabled />);

		await expect
			.element(screen.getByRole("textbox", { name: "Nome da sala" }))
			.toBeDisabled();
	});
});

describe("TextareaField", () => {
	it("labels, describes and submits a textarea", async () => {
		const onValues = vi.fn();
		const screen = await render(
			<ValuesForm onValues={onValues}>
				<TextareaField
					name="message"
					label="Comentário"
					description="O estudante vê este texto."
					rows={3}
				/>
			</ValuesForm>,
		);

		const textarea = screen.getByRole("textbox", { name: "Comentário" });
		await expect.element(textarea).toHaveAttribute("rows", "3");
		await expect
			.element(textarea)
			.toHaveAccessibleDescription("O estudante vê este texto.");

		await textarea.fill("Boa pergunta de abertura.");
		await screen.getByRole("button", { name: "Salvar" }).click();

		expect(onValues).toHaveBeenCalledWith({
			message: "Boa pergunta de abertura.",
		});
	});
});
