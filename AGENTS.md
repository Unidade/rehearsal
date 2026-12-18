# Rehearsal

Start with [docs/README.md](docs/README.md). See the [architecture guide](docs/architecture.md) for ownership, [remaining work](docs/remaining-work.md) for open work, and [CONTEXT.md](CONTEXT.md) for domain names.

## Working agreements

- Use standalone pnpm and Node at the versions in [package.json](package.json). Leave Corepack disabled.
- Check requested behavior and run relevant type checks, tests and builds. Lefthook runs `pnpm verify` before push.
- Commit focused, working changes with their [documentation](docs/README.md#writing-docs). Omit co-author trailers and "Generated with" lines from commits and PRs.
- `main` only merges verified commits: sign locally with a key registered on GitHub, or create the PR's commits through GitHub's `createCommitOnBranch` GraphQL API, which signs them.

## Code boundaries

- Fastify owns access control, domain rules, AI orchestration and persistence. Use Drizzle schemas and generated migrations for SQLite.
- Keep transitions, clock calculations and errors in the owning module behind a small validated interface. Use domain-qualified names.
- Model expected failures as Better Result tagged errors. Map them exhaustively to stable HTTP error codes at the transport boundary.
- Keep `apps/web` a static SPA. Call same-origin `/api` through `src/api/` and `src/lib/api-client.ts`. Keep domain decisions and Result classes on the server.

## Configuration

- Commit encrypted credentials in the root `.env`. App `.env` files contain plaintext settings only. Keep `.env.keys` private.
- Declare variables, storage and redaction in the adjacent `Dotenv.toml`. Add credential names to `.secretlintrc.json`. Run `pnpm env:check` and `pnpm env:scan`.
- Use dotenvx-backed scripts and `pnpm compose`. Bare Compose can pass ciphertext to services. See [deployment](docs/deployment.md) for production and credential rotation.

<!-- BEGIN:turborepo-agent-rules -->

# This is NOT the Turborepo you know

Turborepo configuration, task behavior, and CLI commands can vary between installed versions and may differ from your training data. Resolve the `turbo` package from this file's directory or relevant workspace; in monorepos, it may not be visible from the repository root. For example, run `node -p "require.resolve('turbo/package.json')"` from a workspace that depends on `turbo`.

Read `docs/README.md` inside that installed package first, then read the relevant pages from its `docs/` directory before changing Turborepo configuration or commands. Heed deprecation notices. These bundled docs match the installed package version and are available without network access.

This block is written and re-added by `turbo` before repository-scoped commands when an AI agent is detected. In the Turborepo source repository, its template is defined in `crates/turborepo-cli/src/cli/agent_guidance.rs`. Removing the managed block while updates are enabled means a later qualifying invocation will add it again. Set `"agentGuidance": false` in the root `turbo.json` or `turbo.jsonc` to opt out; this does not remove an existing block. Keep the block committed with your work to avoid an uncommitted change on the next agent invocation.
<!-- END:turborepo-agent-rules -->
