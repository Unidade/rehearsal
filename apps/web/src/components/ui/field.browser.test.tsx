import { createRef, useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-react";

import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";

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
			<Field
				label="Nome da sala"
				description="Visível para os estudantes."
				error={error}
			>
				<Input
					name="roomName"
					value={name}
					onValueChange={(next) => {
						setName(next);
						setError(undefined);
					}}
				/>
			</Field>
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

describe("Field", () => {
	it("names the control by its label and describes it with the visible hint", async () => {
		const screen = await render(
			<Field label="Nome da sala" description="Visível para os estudantes.">
				<Input name="roomName" />
			</Field>,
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
				<Field label="Título" description="Curto.">
					<Input name="title" />
				</Field>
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
				<Field label="Nome da sala" description="Visível para os estudantes.">
					<Input id="room-name" aria-describedby="room-rules" />
				</Field>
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

	it("leaves refs, native attributes and events to the control", async () => {
		const ref = createRef<HTMLInputElement>();
		const onBlur = vi.fn();
		const onValues = vi.fn();
		const screen = await render(
			<ValuesForm onValues={onValues}>
				<Field label="Duração">
					<Input
						ref={ref}
						name="minutes"
						type="number"
						min={1}
						required
						defaultValue="15"
						onBlur={onBlur}
					/>
				</Field>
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

	it("disables its control", async () => {
		const screen = await render(
			<Field label="Nome da sala" disabled>
				<Input />
			</Field>,
		);

		await expect
			.element(screen.getByRole("textbox", { name: "Nome da sala" }))
			.toBeDisabled();
	});

	it("labels a control nested in an adornment wrapper", async () => {
		const screen = await render(
			<Field label="Prazo final" description="Fuso horário: America/Sao_Paulo.">
				<div className="relative">
					<Input name="dueAt" type="datetime-local" />
				</div>
			</Field>,
		);

		const input = screen.getByLabelText("Prazo final");
		await expect.element(input).toHaveAttribute("name", "dueAt");
		await expect
			.element(input)
			.toHaveAccessibleDescription("Fuso horário: America/Sao_Paulo.");
	});

	it("keeps help beside the label without renaming the control", async () => {
		const screen = await render(
			<Field
				label="Contexto, objetivos e limites"
				help="É o roteiro que a IA segue a cada resposta."
			>
				<Textarea name="systemPrompt" />
			</Field>,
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

	it("keeps a hidden label as the accessible name", async () => {
		const screen = await render(
			<Field label="Comentário para o estudante" hideLabel>
				<Input />
			</Field>,
		);

		await expect
			.element(
				screen.getByRole("textbox", { name: "Comentário para o estudante" }),
			)
			.toBeVisible();
		expect(
			screen
				.getByText("Comentário para o estudante")
				.element()
				.closest(".sr-only"),
		).not.toBeNull();
	});

	it("reports each control's new value through onValueChange", async () => {
		const onTitle = vi.fn();
		const onPrompt = vi.fn();
		const onJudgment = vi.fn();
		const screen = await render(
			<>
				<Field label="Título">
					<Input onValueChange={onTitle} />
				</Field>
				<Field label="Enunciado">
					<Textarea onValueChange={onPrompt} />
				</Field>
				<Field label="Avaliação">
					<NativeSelect defaultValue="met" onValueChange={onJudgment}>
						<option value="met">Atendeu</option>
						<option value="missed">Não atendeu</option>
					</NativeSelect>
				</Field>
			</>,
		);

		await screen.getByRole("textbox", { name: "Título" }).fill("Prioridades");
		await screen.getByRole("textbox", { name: "Enunciado" }).fill("Qual?");
		await screen
			.getByRole("combobox", { name: "Avaliação" })
			.selectOptions("missed");

		expect(onTitle).toHaveBeenLastCalledWith("Prioridades", expect.anything());
		expect(onPrompt).toHaveBeenLastCalledWith("Qual?", expect.anything());
		expect(onJudgment).toHaveBeenLastCalledWith("missed", expect.anything());
	});

	it("labels, describes and submits a textarea", async () => {
		const onValues = vi.fn();
		const screen = await render(
			<ValuesForm onValues={onValues}>
				<Field label="Comentário" description="O estudante vê este texto.">
					<Textarea name="message" rows={3} />
				</Field>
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
