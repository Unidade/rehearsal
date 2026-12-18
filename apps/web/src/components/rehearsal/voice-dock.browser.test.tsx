import { expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import { REHEARSAL_MICROPHONE_SYSTEM_MUTE_HINT } from "@/lib/rehearsal-microphone-system-mute";
import type { RehearsalWorkspaceView } from "@/lib/rehearsal-workspace-view";
import { useAudioStore } from "@/stores/audio-store";
import { RehearsalMicrophoneSystemMuteAlert } from "./microphone-system-mute-alert";
import { VoiceDock } from "./voice-dock";
import "@/styles.css";

/** Lets React render whatever an event scheduled before absence is asserted. */
async function nextPaint() {
	for (let frame = 0; frame < 2; frame++) {
		await new Promise((resolve) => requestAnimationFrame(resolve));
	}
}

/** The banner and the dock on the stage that `styles.css` sizes per view. */
function Workspace({ view }: { view: RehearsalWorkspaceView }) {
	return (
		<div className="flex h-dvh flex-col">
			<RehearsalMicrophoneSystemMuteAlert phase="live" placement="banner" />
			<div className="rehearsal-workspace" data-view={view}>
				<div data-area="stage">
					<div className="relative h-full overflow-hidden">
						<div className="absolute inset-x-0 bottom-0 p-2">
							<VoiceDock phase="live" compact={view === "atividades"} />
						</div>
					</div>
				</div>
			</div>
		</div>
	);
}

it.each([
	{ view: "conversa", width: 390 },
	{ view: "conversa", width: 1280 },
	{ view: "atividades", width: 390 },
	{ view: "atividades", width: 1280 },
] as const)(
	"announces system mute on the published microphone once, uncut ($view at $width px)",
	async ({ view, width }) => {
		const previous = useAudioStore.getState();
		const context = new AudioContext();
		const track = context
			.createMediaStreamDestination()
			.stream.getAudioTracks()[0];
		const replacement = track.clone();
		// Chromium exposes muted as read-only. Simulate OS transitions on a silent track.
		function systemMute(muted: boolean) {
			Object.defineProperty(track, "muted", {
				configurable: true,
				value: muted,
			});
			track.dispatchEvent(new Event(muted ? "mute" : "unmute"));
		}
		try {
			await page.viewport(width, 700);
			systemMute(true);
			useAudioStore.setState({
				microphoneTrack: track,
				isMuted: false,
				isMicReady: true,
			});
			const screen = await render(<Workspace view={view} />);
			const alert = screen.getByRole("alert");
			await expect
				.element(alert)
				.toHaveTextContent(REHEARSAL_MICROPHONE_SYSTEM_MUTE_HINT);
			// The stage clips what does not fit, so every pixel must show.
			await expect.element(alert).toBeInViewport({ ratio: 1 });
			// Below `lg` it must also stay off the stage, clear of the avatar.
			expect(alert.element().closest('[data-area="stage"]') === null).toBe(
				width < 1024,
			);
			systemMute(false);
			await expect.element(alert).not.toBeInTheDocument();
			systemMute(true);
			await expect.element(alert).toBeVisible();
			useAudioStore.setState({ isMuted: true });
			await expect.element(alert).not.toBeInTheDocument();
			useAudioStore.setState({ isMuted: false });
			await expect.element(alert).toBeVisible();
			useAudioStore.setState({ microphoneTrack: replacement });
			await expect.element(alert).not.toBeInTheDocument();
			systemMute(false);
			systemMute(true);
			await nextPaint();
			await expect.element(alert).not.toBeInTheDocument();
		} finally {
			useAudioStore.setState(previous);
			track.stop();
			replacement.stop();
			await context.close();
		}
	},
);
