# Dependency upgrades

Versions live in each `package.json`, shared ones in the `catalog:` of [pnpm-workspace.yaml](../pnpm-workspace.yaml), and Node and pnpm in the root `devEngines`. Container images are pinned in the Compose files and Dockerfiles. The lockfile and these files are the inventory; this page is the procedure.

## Review

```sh
pnpm -r outdated --format json   # direct upgrades
pnpm audit --json                # advisories in the resolved graph
```

An advisory on a dependency path does not by itself establish exposure; check whether the vulnerable code runs in a shipped process. Registry versions alone establish no speed or bundle-size gain.

## Upgrade order

Upgrade one group per pull request and run `pnpm verify` for each. Fix security advisories first.

1. **Runtime security.** Fastify, Vite and anything on a shipped request path. Check every locked copy, including peers. Keep Vite development servers private.
2. **Transitive fixes.** Refresh compatible lockfile entries and compare audit paths before and after.
3. **Auth and web.** Keep Better Auth on one version across the API, its Drizzle adapter and the SPA, then exercise sign-in and session renewal. Pair React with React DOM, Tailwind with its Vite plugin and TanStack Router with its generator; check generated routes and rendered styles.
4. **Media and AI.** Keep LiveKit Agents and all its plugins on one release, and check room joins, interruptions and reconnects with the client, RTC and server SDKs. Test the `openai` client's streaming against DeepSeek separately. Pair Three.js with its types and check skinned avatar animation before accepting a new 0.x minor.
5. **Tooling and majors.** Pair Oxlint with its plugins and review new findings separately. Keep `@types/node` on the runtime's major. When bumping `turbo`, keep the root `devDependency` exact: both Dockerfiles download the matching release by reading it.

Voice and avatar changes need the running-environment checks in [remaining work](remaining-work.md) as well as `pnpm verify`.
