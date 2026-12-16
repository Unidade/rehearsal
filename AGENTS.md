# Rehearsal

Rehearsal is the only product name. Start with [docs/README.md](docs/README.md): the [architecture plan](docs/architecture-plan.md) holds the target architecture and remaining steps, and [CONTEXT.md](CONTEXT.md) holds the domain vocabulary.

## Toolchain

- Use the standalone pnpm 12.11.2 CLI for packages, scripts, tests, and builds. Do not install or enable Corepack. Applications run on Node 24; Bun is not part of the toolchain.
- `pnpm verify` is the full gate (env checks, secret scan, lint, types, tests, build), and lefthook runs it on pre-push. There is no hosted CI; the hooks are the gate.
- Before completion, audit the requirements and run the relevant type checks, tests, and builds.
- Keep changes focused and commit working checkpoints without co-author trailers.

## Architecture

- Fastify owns authentication, authorization, domain behavior, AI orchestration, and persistence, and serves the web build from the same origin.
- `apps/web` is a static single-page app (Vite and TanStack Router) with no server code. It calls `/api` on its own origin through `src/lib/api-client.ts` and `src/api/`. Keep domain rules out of routes, stores, and UI modules.
- Use SQLite with Drizzle schemas and generated migrations.
- Prefer deep domain modules with small validated interfaces; delete obsolete adapters and abstractions.
- Represent expected domain failures with Better Result v3 tagged errors inside Fastify modules. Map them exhaustively to stable HTTP error codes at the transport seam; never expose Result classes to the browser.
- Keep lifecycle states, transitions, clock calculations, and error codes in their owning domain module. Never reproduce them with raw strings or inline conditional state logic in routes, stores, or UI modules.
- Use explicit, domain-qualified Java-style names for classes, functions, constants, and error codes. A name identifies its domain and behavior without relying on caller context; prefer a precise medium-length name over a generic short one, without words that convey nothing.

## Environment

- `.env` files are managed with [dotenvx](https://dotenvx.com) and are committed. The root `.env` holds every credential, encrypted, plus plaintext Compose config; each app's `.env` holds plaintext config only. `.env.keys` holds the private key and is gitignored; a clone needs that file and nothing else.
- Each `.env` is declared by the `Dotenv.toml` beside it ([spec](https://dotenvx.com/docs/dotenv-toml/)). `pnpm env:check` uses `dotenvx run --strict --no-exec` on every plane. Launchers apply the same rules before starting a process. Declare a new variable in its Dotenv.toml. Do not hand-write env validation or secret scanning.
- Anything that reads a credential goes through dotenvx: `dev`/`start`/`test` scripts wrap their process in `dotenvx run`, and Compose is `pnpm compose`, never bare `docker compose`, which would interpolate the ciphertext and start the stack with it.
- Add or rotate a credential with `pnpm env:set NAME`, which prompts for the value and pins `-f .env -fk .env.keys`. Non-interactively, use `pnpm -s env:set NAME value`; without `-s`, pnpm echoes the plaintext. Never run an unqualified mutating dotenvx command from a child directory. Add a new credential name to the pattern rule in `.secretlintrc.json`.
- `pnpm env:scan` (Docker protection and Secretlint, with Secretlint also checking staged files) is the guard against a plaintext credential. Declare storage and redaction explicitly in `Dotenv.toml`.
- dotenvx is pinned to the same version in `package.json` and `mise.toml`. Keys stay in `.env.keys`. Restore the matching key before mutation. Use `--algo mlkem768 --custody env-keys` for ML-KEM-768 and AES-256-GCM. See [deployment](docs/deployment.md) for CLI selection and key distribution.

## Documentation

Docs describe how the system works and what remains, not when it changed: no dates, commit hashes, or test counts. Update the affected docs in the commit that changes the behavior, and delete a doc once nothing current depends on it.

<!-- BEGIN:turborepo-agent-rules -->

# This is NOT the Turborepo you know

Turborepo configuration, task behavior, and CLI commands can vary between installed versions and may differ from your training data. Resolve the `turbo` package from this file's directory or relevant workspace; in monorepos, it may not be visible from the repository root. For example, run `node -p "require.resolve('turbo/package.json')"` from a workspace that depends on `turbo`.

Read `docs/README.md` inside that installed package first, then read the relevant pages from its `docs/` directory before changing Turborepo configuration or commands. Heed deprecation notices. These bundled docs match the installed package version and are available without network access.

This block is written and re-added by `turbo` before repository-scoped commands when an AI agent is detected. In the Turborepo source repository, its template is defined in `crates/turborepo-cli/src/cli/agent_guidance.rs`. Removing the managed block while updates are enabled means a later qualifying invocation will add it again. Set `"agentGuidance": false` in the root `turbo.json` or `turbo.jsonc` to opt out; this does not remove an existing block. Keep the block committed with your work to avoid an uncommitted change on the next agent invocation.
<!-- END:turborepo-agent-rules -->
