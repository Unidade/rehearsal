import { expect, it, vi } from "vitest";
import { LiveAgentDiagnostics } from "./live-agent-diagnostics";

it("bounds outstanding acknowledgements and ignores stale events after close", () => {
	const log = vi.spyOn(console, "info").mockImplementation(() => {});
	try {
		const diagnostics = new LiveAgentDiagnostics("attempt", performance.now());
		for (let i = 0; i < 66; i++) diagnostics.sent(String(i));
		diagnostics.acknowledged("0");
		diagnostics.acknowledged("65");
		diagnostics.acknowledged("65");
		diagnostics.close();
		diagnostics.acknowledged("64");
		expect(log).toHaveBeenCalledTimes(2);
		expect(JSON.parse(log.mock.calls[0][0])).toMatchObject({
			stage: "typed_ack",
			clientMessageId: "65",
		});
		expect(JSON.parse(log.mock.calls[1][0])).toMatchObject({
			stage: "closed",
			pendingAcks: 63,
		});
	} finally {
		log.mockRestore();
	}
});
it("isolates a broken console sink", () => {
	const log = vi.spyOn(console, "info").mockImplementation(() => {
		throw new Error();
	});
	try {
		const diagnostics = new LiveAgentDiagnostics("attempt", performance.now());
		expect(() => diagnostics.speechCreated("speech_123")).not.toThrow();
		expect(() => diagnostics.close()).not.toThrow();
	} finally {
		log.mockRestore();
	}
});
