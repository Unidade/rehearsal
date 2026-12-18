import { Tabs } from "@base-ui/react/tabs";
import { expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import type { RehearsalBootState } from "@/hooks/useRehearsalBoot";
import type { RehearsalWorkspaceView } from "@/lib/rehearsal-workspace-view";
import { RehearsalLiveAgentRecovery } from "./live-agent-recovery";
import {
	REHEARSAL_STAGE_PRESENTATION,
	RehearsalStage,
} from "./rehearsal-stage";
import { RehearsalWorkspaceLayout } from "./rehearsal-workspace-layout";
import "@/styles.css";

// The layout is under test, not WebGL or the avatar's files.
vi.mock("@/components/avatar/AvatarScene", () => ({ AvatarScene: () => null }));

const FAILED_AUDIO: RehearsalBootState = {
	phase: "audio-error",
	isAudioEnabled: true,
	isOverlayVisible: false,
	isMicLocked: true,
	isVoiceEnabled: true,
	title: "Áudio indisponível",
	description: "",
	error:
		"A conversa por voz foi interrompida porque uma fala não pôde ser salva. Tente novamente.",
};
const FAILED_SCENARIO: RehearsalBootState = {
	...FAILED_AUDIO,
	phase: "asset-error",
	isAudioEnabled: false,
	isOverlayVisible: true,
	title: "Não foi possível carregar o cenário",
	description: "Verifique sua conexão e tente novamente.",
	error: null,
};

function Workspace({
	view,
	boot,
	onRetry,
}: {
	view: RehearsalWorkspaceView;
	boot: RehearsalBootState;
	onRetry: () => void;
}) {
	return (
		<Tabs.Root value={view} className="flex h-dvh flex-col">
			<RehearsalLiveAgentRecovery
				boot={boot}
				onRetry={onRetry}
				placement="banner"
			/>
			<RehearsalWorkspaceLayout
				view={view}
				transcript={null}
				stage={
					<RehearsalStage
						boot={boot}
						onRetry={onRetry}
						presentation={
							view === "atividades"
								? REHEARSAL_STAGE_PRESENTATION.CARD
								: REHEARSAL_STAGE_PRESENTATION.STAGE
						}
						stakeholderName="Ana"
					/>
				}
				activities={
					<textarea aria-label="Resposta" className="block size-full" />
				}
			/>
		</Tabs.Root>
	);
}

it.each([
	{ device: "small phone", width: 360, height: 568 },
	{ device: "phone", width: 390, height: 844 },
	{ device: "phone in landscape", width: 844, height: 334 },
	{ device: "tablet", width: 768, height: 1024 },
	{ device: "desktop", width: 1280, height: 800 },
])(
	"keeps answers, messages and retries uncovered on a $device",
	async ({ width, height }) => {
		await page.viewport(width, height);
		const onRetry = vi.fn();
		const screen = await render(
			<Workspace view="conversa" boot={FAILED_AUDIO} onRetry={onRetry} />,
		);
		const retry = screen.getByRole("button", { name: "Tentar novamente" });
		const stage = screen.container.querySelector('[data-area="stage"]');
		if (!stage) throw new Error("The layout must render the stage");

		for (const view of ["conversa", "atividades"] as const) {
			for (const { boot, message } of [
				{ boot: FAILED_AUDIO, message: screen.getByRole("alert") },
				{
					boot: FAILED_SCENARIO,
					message: screen
						.getByRole("status")
						.filter({ hasText: FAILED_SCENARIO.title }),
				},
			]) {
				onRetry.mockClear();
				await screen.rerender(
					<Workspace view={view} boot={boot} onRetry={onRetry} />,
				);
				await expect.element(message).toBeInViewport({ ratio: 1 });
				await expect.element(retry).toBeInViewport({ ratio: 1 });
				// A real click, so it fails when something lies over the button.
				await retry.click({ timeout: 2000 });
				expect(onRetry).toHaveBeenCalledOnce();
			}
		}

		// Still in Atividades: the Stakeholder has room of its own.
		const card = stage.getBoundingClientRect();
		const answer = screen
			.getByRole("textbox", { name: "Resposta" })
			.element()
			.getBoundingClientRect();
		expect(card.height).toBeGreaterThanOrEqual(64);
		expect(card.bottom <= answer.top || card.right <= answer.left).toBe(true);
	},
);
