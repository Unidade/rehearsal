import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { ConfirmDialog } from "@/components/ui/confirm-dialog";

function Confirmation({
	onConfirm,
	pending = false,
	children,
}: {
	onConfirm: () => void;
	pending?: boolean;
	children?: React.ReactNode;
}) {
	const [open, setOpen] = useState(true);
	return (
		<ConfirmDialog
			open={open}
			onOpenChange={setOpen}
			title="Arquivar sala"
			description="Arquivar é definitivo."
			confirmLabel="Arquivar"
			pending={pending}
			onConfirm={onConfirm}
		>
			{children}
		</ConfirmDialog>
	);
}

// Browser tests load no stylesheet, so Base UI's unstyled inert layer covers
// the popup and pointer clicks miss it; these tests focus and use the keyboard.
describe("ConfirmDialog", () => {
	it("confirms once from its button without submitting a surrounding form", async () => {
		const onConfirm = vi.fn();
		const onOuterSubmit = vi.fn((event: React.FormEvent) =>
			event.preventDefault(),
		);
		const screen = await render(
			<form onSubmit={onOuterSubmit}>
				<Confirmation onConfirm={onConfirm} />
			</form>,
		);

		screen.getByRole("button", { name: "Arquivar" }).element().focus();
		await userEvent.keyboard("{Enter}");

		expect(onConfirm).toHaveBeenCalledOnce();
		expect(onOuterSubmit).not.toHaveBeenCalled();
	});

	it("confirms on Enter in a field only once the field is valid", async () => {
		const onConfirm = vi.fn();
		const screen = await render(
			<Confirmation onConfirm={onConfirm}>
				<input aria-label="Prazo" required />
			</Confirmation>,
		);
		const deadline = screen.getByRole("textbox", { name: "Prazo" });

		deadline.element().focus();
		await userEvent.keyboard("{Enter}");
		expect(onConfirm).not.toHaveBeenCalled();

		await deadline.fill("2027-01-10");
		await userEvent.keyboard("{Enter}");
		expect(onConfirm).toHaveBeenCalledOnce();
	});

	it("stays open while the confirmed action is pending", async () => {
		const screen = await render(<Confirmation onConfirm={() => {}} pending />);

		await expect
			.element(screen.getByRole("button", { name: "Salvando..." }))
			.toBeDisabled();
		await userEvent.keyboard("{Escape}");
		await expect
			.element(screen.getByRole("alertdialog", { name: "Arquivar sala" }))
			.toBeVisible();
	});
});
