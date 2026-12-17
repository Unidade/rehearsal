import { describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-react";

import type { MicrophoneCheck } from "@/hooks/useMicrophoneCheck";
import { REHEARSAL_MICROPHONE_PREVIEW_STATUS } from "@/lib/rehearsal-microphone-preview";
import { MicrophoneCheckPanel } from "./microphone-check-panel";

function createMicrophoneCheck(
	change: Partial<MicrophoneCheck> = {},
): MicrophoneCheck {
	return {
		status: REHEARSAL_MICROPHONE_PREVIEW_STATUS.PENDING,
		inputs: [
			{ deviceId: "headset", label: "Headset USB" },
			{ deviceId: "laptop", label: "" },
		],
		requestedDeviceId: null,
		capturedDeviceId: null,
		track: null,
		select: vi.fn(),
		retry: vi.fn(),
		...change,
	};
}

describe("MicrophoneCheckPanel", () => {
	it("offers the browser default first and requests null for it", async () => {
		const check = createMicrophoneCheck({ requestedDeviceId: "headset" });
		const screen = await render(
			<MicrophoneCheckPanel
				check={check}
				statusMessageId="microphone-status"
			/>,
		);

		const select = screen.getByRole("combobox", { name: "Escolher microfone" });
		await expect.element(select).toHaveValue("headset");
		await expect
			.element(screen.getByRole("option").first())
			.toHaveTextContent("Padrão do navegador");
		await expect
			.element(screen.getByRole("option", { name: "Microfone 2" }))
			.toBeInTheDocument();

		await select.selectOptions("Padrão do navegador");

		expect(check.select).toHaveBeenCalledWith(null);
	});

	it("describes the choice with the input the browser actually opened", async () => {
		const check = createMicrophoneCheck({ capturedDeviceId: "headset" });
		const screen = await render(
			<MicrophoneCheckPanel
				check={check}
				statusMessageId="microphone-status"
			/>,
		);

		await expect
			.element(screen.getByRole("combobox", { name: "Escolher microfone" }))
			.toHaveAccessibleDescription("Usando: Headset USB");
	});
	it("offers one status and a retry when the device is busy", async () => {
		const check = createMicrophoneCheck({
			status: REHEARSAL_MICROPHONE_PREVIEW_STATUS.BUSY,
		});
		const screen = await render(
			<MicrophoneCheckPanel check={check} statusMessageId="busy" />,
		);
		await expect.element(screen.getByRole("status")).toBeVisible();
		await screen.getByRole("button", { name: "Tentar de novo" }).click();
		expect(check.retry).toHaveBeenCalledOnce();
	});
});
