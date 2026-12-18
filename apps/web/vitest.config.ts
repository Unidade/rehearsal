import { fileURLToPath, URL } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import { playwright } from "@vitest/browser-playwright";
import viteReact from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
	resolve: {
		alias: {
			"@": fileURLToPath(new URL("./src", import.meta.url)),
		},
	},
	test: {
		projects: [
			{
				// Browser-adjacent logic (machines, coordinators, transcript
				// normalization, audio playback handles) runs through injected fakes
				// in plain Node. Workflow correctness stays with macro/integration
				// flows against the real application.
				test: {
					name: "node",
					environment: "node",
					include: ["test/**/*.test.ts", "src/**/*.test.ts"],
				},
			},
			{
				// Shared components render in a real Chromium so labels,
				// descriptions, focus and keyboard behavior are checked as a browser
				// computes them. Install it once with
				// `pnpm --filter @rehearsal/web exec playwright install chromium`.
				// Tailwind compiles `styles.css` for the tests that import it.
				plugins: [viteReact(), tailwindcss()],
				// Vite scans entries only when it re-bundles dependencies. Forcing
				// that each run means a newly imported package is bundled before
				// the run instead of mid-run, where already loaded modules would
				// keep a second React copy.
				optimizeDeps: {
					entries: ["src/**/*.browser.test.tsx"],
					force: true,
				},
				test: {
					name: "browser",
					include: ["src/**/*.browser.test.tsx"],
					setupFiles: ["src/test/browser-setup.ts"],
					browser: {
						enabled: true,
						headless: true,
						provider: playwright(),
						instances: [{ browser: "chromium" }],
					},
				},
			},
		],
	},
});
