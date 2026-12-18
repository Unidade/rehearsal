import { expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import { REHEARSAL_MICROPHONE_SYSTEM_MUTE_HINT } from "@/lib/rehearsal-microphone-system-mute";
import { useAudioStore } from "@/stores/audio-store";
import { VoiceDock } from "./voice-dock";
import "@/styles.css";

/** Lets React render whatever an event scheduled before absence is asserted. */
async function nextPaint() {
	for (let frame = 0; frame < 2; frame++) {
		await new Promise((resolve) => requestAnimationFrame(resolve));
	}
}

it.each([false, true])(
	"announces system mute on the published microphone (compact %s)",
	async (compact) => {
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
			// Phone width: the compact dock hides its waveform here, so the alert
			// is the only sign of a system mute.
			await page.viewport(390, 844);
			systemMute(true);
			useAudioStore.setState({
				microphoneTrack: track,
				isMuted: false,
				isMicReady: true,
			});
			const screen = await render(<VoiceDock phase="live" compact={compact} />);
			const alert = screen.getByRole("alert");
			await expect
				.element(alert)
				.toHaveTextContent(REHEARSAL_MICROPHONE_SYSTEM_MUTE_HINT);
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
