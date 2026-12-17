import { describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-react";

import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import {
	NativeSelect,
	NativeSelectOption,
} from "@/components/ui/native-select";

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

describe("NativeSelect", () => {
	it("is labelled and described by its field and submits the chosen option", async () => {
		const onValues = vi.fn();
		const screen = await render(
			<ValuesForm onValues={onValues}>
				<Field>
					<FieldLabel>Avaliação</FieldLabel>
					<NativeSelect name="judgment" defaultValue="partial" size="sm">
						<NativeSelectOption value="met">Atendeu</NativeSelectOption>
						<NativeSelectOption value="partial">Parcial</NativeSelectOption>
						<NativeSelectOption value="missed">Não atendeu</NativeSelectOption>
					</NativeSelect>
					<FieldDescription>Visível para o estudante.</FieldDescription>
				</Field>
			</ValuesForm>,
		);

		const select = screen.getByRole("combobox", { name: "Avaliação" });
		await expect.element(select).toHaveValue("partial");
		await expect
			.element(select)
			.toHaveAccessibleDescription("Visível para o estudante.");

		await select.selectOptions("missed");
		await screen.getByRole("button", { name: "Salvar" }).click();

		expect(onValues).toHaveBeenCalledWith({ judgment: "missed" });
	});

	it("leaves a disabled select out of the form", async () => {
		const onValues = vi.fn();
		const screen = await render(
			<ValuesForm onValues={onValues}>
				<label htmlFor="microphone">Microfone</label>
				<NativeSelect id="microphone" name="deviceId" disabled>
					<NativeSelectOption value="default">Padrão</NativeSelectOption>
				</NativeSelect>
			</ValuesForm>,
		);

		await expect
			.element(screen.getByRole("combobox", { name: "Microfone" }))
			.toBeDisabled();
		await screen.getByRole("button", { name: "Salvar" }).click();

		expect(onValues).toHaveBeenCalledWith({});
	});
});
