import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)(
	process.env.PLAYWRIGHT_PATH ?? "playwright",
);
const browser = await chromium.launch({
	executablePath: process.env.CHROMIUM_PATH,
	args: ["--autoplay-policy=no-user-gesture-required"],
});
try {
	for (const rate of [1, 4]) {
		const page = await browser.newPage({
			viewport:
				rate === 1 ? { width: 1280, height: 800 } : { width: 390, height: 844 },
		});
		page.on("pageerror", (e) => console.error(e.message));
		const cdp = await page.context().newCDPSession(page);
		await cdp.send("Emulation.setCPUThrottlingRate", { rate });
		await page.goto("http://localhost:5189/scripts/microphone-benchmark.html");
		await page.waitForFunction(() => window.runBenchmark !== undefined);
		await cdp.send("Tracing.start", {
			categories: "devtools.timeline",
			transferMode: "ReturnAsStream",
		});
		const result = await page.evaluate(() => window.runBenchmark());
		console.log({ rate, ...result });
		if (
			result.extraCaptures ||
			result.commits ||
			result.previewCommits ||
			result.leaks ||
			!result.borrowedTrackLive ||
			result.onsets !== 20 ||
			result.muteClearMs === null
		)
			process.exitCode = 1;
		const trace = new Promise((resolve) =>
			cdp.once("Tracing.tracingComplete", resolve),
		);
		await cdp.send("Tracing.end");
		const { stream } = await trace;
		const { writeFile } = await import("node:fs/promises");
		let data = "";
		while (true) {
			const chunk = await cdp.send("IO.read", { handle: stream });
			data += chunk.data;
			if (chunk.eof) break;
		}
		await writeFile("/tmp/rehearsal-mic-" + rate + ".json", data);
		await page.close();
	}
} finally {
	await browser.close();
}
