import { fileURLToPath, URL } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import { devtools } from "@tanstack/devtools-vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { defineConfig } from "vite";

/**
 * Where `pnpm dev` finds Fastify. The browser only ever calls its own origin;
 * in development that origin is Vite, which forwards API and media requests.
 */
const REHEARSAL_DEVELOPMENT_API_ORIGIN = "http://localhost:3001";

export default defineConfig({
	server: {
		proxy: {
			"/api": {
				target: REHEARSAL_DEVELOPMENT_API_ORIGIN,
				changeOrigin: false,
			},
			"/assets": {
				target: REHEARSAL_DEVELOPMENT_API_ORIGIN,
				changeOrigin: false,
			},
		},
	},
	build: {
		// Fastify serves the API's media under /assets/, so the client's hashed
		// chunks need a prefix of their own.
		assetsDir: "static",
	},
	plugins: [
		devtools(),
		// Must precede the React plugin so route files are split before JSX
		// is transformed.
		tanstackRouter({ target: "react", autoCodeSplitting: true }),
		viteReact(),
		tailwindcss(),
	],
	resolve: {
		tsconfigPaths: true,
		alias: {
			"@": fileURLToPath(new URL("./src", import.meta.url)),
		},
	},
});
