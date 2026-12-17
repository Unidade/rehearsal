import { Tabs } from "@base-ui/react/tabs";
import { useState } from "react";
import { expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { RehearsalViewSwitch } from "@/components/rehearsal/rehearsal-view-switch";
import { RehearsalWorkspaceLayout } from "@/components/rehearsal/rehearsal-workspace-layout";
import { createRehearsalActivityWorkspace } from "@/lib/rehearsal-activity-workspace";
import type { RehearsalWorkspaceView } from "@/lib/rehearsal-workspace-view";
import { ChoiceCard, ChoiceGroup } from "./choice-group";
import { Pagination } from "./pagination";

function Pages() {
	const [page, setPage] = useState(1);
	return (
		<Pagination
			currentPage={page}
			onPageChange={setPage}
			pageCount={2}
			label="Salas"
		/>
	);
}

it("keeps pagination inside the result set", async () => {
	const screen = await render(<Pages />);
	const prev = screen.getByRole("button", { name: "Anterior" });
	const next = screen.getByRole("button", { name: "Próxima" });
	await expect.element(prev).toBeDisabled();
	await next.click();
	await expect.element(next).toBeDisabled();
	await prev.click();
	await expect.element(prev).toBeDisabled();
});

function Voices({ preview }: { preview: () => void }) {
	const [voice, setVoice] = useState("a");
	return (
		<ChoiceGroup
			aria-label="Voz"
			value={voice}
			onValueChange={setVoice}
			className="grid"
		>
			<ChoiceCard value="a" className="">
				Ana
			</ChoiceCard>
			<button type="button" onClick={preview}>
				Ouvir
			</button>
			<ChoiceCard value="b" className="">
				Bia
			</ChoiceCard>
		</ChoiceGroup>
	);
}

it("keeps playback independent of keyboard selection", async () => {
	const preview = vi.fn();

	const screen = await render(<Voices preview={preview} />);
	const ana = screen.getByRole("radio", { name: "Ana" });
	const bia = screen.getByRole("radio", { name: "Bia" });
	await ana.click();
	await userEvent.keyboard("{ArrowRight}");
	await expect.element(bia).toHaveFocus();
	await expect.element(bia).toBeChecked();
	await screen.getByRole("button", { name: "Ouvir" }).click();
	expect(preview).toHaveBeenCalledOnce();
	await expect.element(bia).toBeChecked();
});

function Workspace({
	workspace,
}: {
	workspace: ReturnType<typeof createRehearsalActivityWorkspace>;
}) {
	const [view, setView] = useState<RehearsalWorkspaceView>("conversa");
	return (
		<Tabs.Root
			value={view}
			onValueChange={(v) => {
				if (v === "conversa" || v === "atividades") setView(v);
			}}
		>
			<RehearsalViewSwitch
				view={view}
				activityCount={1}
				activityWorkspace={workspace}
			/>
			<RehearsalWorkspaceLayout
				view={view}
				transcript={<p>Mensagens</p>}
				stage={
					<audio data-testid="stage">
						<track kind="captions" />
					</audio>
				}
				activities={<textarea aria-label="Resposta" />}
			/>
		</Tabs.Root>
	);
}

it("moves tab focus and preserves the draft, transcript and stage", async () => {
	const workspace = createRehearsalActivityWorkspace({
		rehearsalId: "test",
		draftStorage: null,
		finalizeRehearsal: vi.fn(),
		reloadRehearsalWorkspace: vi.fn(),
	});

	const screen = await render(<Workspace workspace={workspace} />);
	const stage = screen.getByTestId("stage").element();
	const messages = screen.getByText("Mensagens").element();
	const conversation = screen.getByRole("tab", { name: "Conversa" });
	const activities = screen.getByRole("tab", { name: /Atividades/ });
	await conversation.click();
	await userEvent.keyboard("{ArrowRight}");
	await expect.element(activities).toHaveFocus();
	await expect
		.element(screen.getByRole("tabpanel", { name: /Atividades/ }))
		.toBeVisible();
	const answer = screen.getByLabelText("Resposta");
	await answer.fill("rascunho");
	await activities.click();
	await userEvent.keyboard("{ArrowLeft}");
	await expect.element(conversation).toHaveFocus();
	await expect
		.element(screen.getByRole("tabpanel", { name: "Conversa" }))
		.toBeVisible();
	await userEvent.keyboard("{ArrowRight}");
	await expect.element(answer).toHaveValue("rascunho");
	expect(screen.getByTestId("stage").element()).toBe(stage);
	expect(screen.getByText("Mensagens").element()).toBe(messages);
});
