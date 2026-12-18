import { expect, it } from "vitest";
import { render } from "vitest-browser-react";
import { REHEARSAL_MICROPHONE_SYSTEM_MUTE_HINT } from "@/lib/rehearsal-microphone-system-mute";
import { useAudioStore } from "@/stores/audio-store";
import { VoiceDock } from "./voice-dock";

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
			await expect.element(alert).not.toBeInTheDocument();
		} finally {
			useAudioStore.setState(previous);
			track.stop();
			replacement.stop();
			await context.close();
		}
	},
);
