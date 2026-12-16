# Dependency review

Run `pnpm -r outdated --format json` for direct upgrades and `pnpm audit --json` for the resolved graph. Latest versions below are candidates. Test each group with `pnpm verify` and compare audit paths before merging. Registry versions alone establish no speed or bundle savings.

## Upgrade order

1. **Vite and Fastify.** Vite 8.3.7 or later fixes [remote code execution on network-exposed development servers](https://github.com/advisories/GHSA-p4f5-76q4-ffq7). Keep development servers private. Fastify 5.12.6 or later fixes a [header validation bypass](https://github.com/advisories/GHSA-389g-gv7q-r4x8). Both fixes fit current ranges. Check every locked Vite copy, including peers.
2. **Transitive security fixes.** Check the paths below after refreshing compatible lockfile entries. The audit reports seven critical entries across six advisories. Dependency presence alone does not establish application exposure.
3. **Auth and web.** Align Better Auth across the API, adapter and SPA to avoid client/server version drift. Exercise login and session renewal. Pair React with React DOM, Tailwind with its Vite plugin, and the router with its generator. Check generated routes and rendered styles.
4. **Media and AI.** Keep LiveKit Agents and its plugins on one release. Check room joins, audio interruption and reconnects with the client, RTC and server SDKs. Test OpenAI streaming separately. Pair Three.js with its types and verify skinned avatar animation before accepting the next 0.x minor.
5. **Tooling and major releases.** Pair Oxlint with its plugins. Review new lint findings separately. Keep Node types on 24.x. Check Fastify plugin compatibility, motion transitions and Secretlint rule compatibility before adopting their new majors.

| Other critical audit paths | Minimum fixed versions reported by pnpm |
| --- | --- |
| shadcn → Express | proxy-addr 2.0.8 |
| TanStack devtools → launch-editor | shell-quote 1.11.0 |
| Better Auth → TanStack Start | @tanstack/react-start 1.168.60 and @tanstack/start-server-core 1.169.39 |
| Drei → cross-env | cross-spawn 7.1.0 |
| Better Auth → Solid | seroval 1.6.2 |

## Direct dependency inventory

The API compiles with TypeScript and uses a separate Vitest config. Only the web app needs Vite directly. Avatar cloning uses the Three.js addon. Drei still brings in three-stdlib and Vitest still resolves Vite. Keep shadcn for its stylesheet and the workspace CLI and type packages for scripts and compilation.

| Package | Locked | Registry latest |
| --- | --- | --- |
| `@better-auth/drizzle-adapter` | 1.7.7 | 1.7.30 |
| `@biomejs/biome` | 2.5.15 | 2.6.11 |
| `@fastify/autoload` | 6.5.1 | 6.6.0 |
| `@fastify/static` | 10.1.6 | 11.0.0 |
| `@fastify/swagger-ui` | 6.1.2 | 6.1.5 |
| `@fastify/swagger` | 9.9.2 | 9.10.0 |
| `@fontsource-variable/geist` | 5.3.0 | 5.3.1 |
| `@livekit/agents-plugin-deepgram` | 1.9.2 | 1.12.1 |
| `@livekit/agents-plugin-fishaudio` | 1.9.2 | 1.12.1 |
| `@livekit/agents-plugin-openai` | 1.9.2 | 1.12.1 |
| `@livekit/agents-plugin-silero` | 1.9.2 | 1.12.1 |
| `@livekit/agents` | 1.9.2 | 1.12.1 |
| `@livekit/protocol` | 1.52.1 | 1.56.0 |
| `@livekit/rtc-node` | 1.1.0 | 1.2.4 |
| `@oxlint/plugins` | 1.87.0 | 1.98.0 |
| `@react-three/fiber` | 9.8.1 | 9.8.2 |
| `@secretlint/secretlint-rule-pattern` | 13.0.7 | 13.1.0 |
| `@secretlint/secretlint-rule-preset-recommend` | 13.0.7 | 13.1.0 |
| `@tailwindcss/vite` | 4.3.3 | 4.3.5 |
| `@tanstack/devtools-vite` | 0.8.5 | 0.8.7 |
| `@tanstack/react-devtools` | 0.10.13 | 0.10.15 |
| `@tanstack/react-router-devtools` | 1.167.2 | 1.167.5 |
| `@tanstack/react-router` | 1.170.42 | 1.171.0 |
| `@tanstack/router-plugin` | 1.168.43 | 1.170.1 |
| `@types/node` | 24.13.3 | 26.6.12 |
| `@types/react` | 19.3.0 | 19.3.4 |
| `@types/three` | 0.186.0 | 0.187.0 |
| `@vitejs/plugin-react` | 6.1.2 | 6.3.1 |
| `better-auth` | 1.7.7 | 1.7.30 |
| `fastify` | 5.12.5 | 5.12.10 |
| `framer-motion` | 14.1.0 | 15.0.3 |
| `lefthook` | 2.2.1 | 2.3.3 |
| `livekit-client` | 2.22.4 | 2.26.3 |
| `livekit-server-sdk` | 2.19.1 | 2.20.2 |
| `lucide-react` | 1.55.0 | 1.92.0 |
| `openai` | 7.32.0 | 7.74.1 |
| `oxlint` | 1.87.0 | 1.98.0 |
| `react-dom` | 19.3.0 | 19.3.1 |
| `react` | 19.3.0 | 19.3.1 |
| `secretlint` | 13.0.7 | 14.1.0 |
| `shadcn` | 4.21.4 | 4.24.1 |
| `tailwind-merge` | 3.7.0 | 3.7.3 |
| `tailwindcss` | 4.3.3 | 4.3.5 |
| `three` | 0.186.1 | 0.187.0 |
| `tsx` | 4.23.15 | 4.23.16 |
| `turbo` | 2.11.7 | 2.11.15 |
| `tw-animate-css` | 1.4.0 | 1.5.0 |
| `vite` | 8.3.4 | 8.4.4 |
| `vitest` | 5.0.4 | 5.1.2 |
| `zod` | 4.6.6 | 4.6.7 |
| `zustand` | 5.0.15 | 5.1.0 |
