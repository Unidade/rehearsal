# AGENTS.md

The Rehearsal live voice worker, built on the LiveKit Agents Node.js SDK. It registers with the self-hosted `livekit-server` from the repository's Compose stack, not LiveKit Cloud. The repository root [AGENTS.md](../../AGENTS.md) applies here too; [README.md](README.md) describes the pipeline, configuration, and layout.

## Working here

- This app is a workspace in the Rehearsal pnpm/Turborepo monorepo. Install from the repository root with `pnpm install`; never add another lockfile or enable Corepack. The worker runs on Node 24.
- `src/main.ts` is the entrypoint the Dockerfile runs; keep that name.
- Biome formats and oxlint lints with the shared rules in `tooling/oxlint-anti-slop`: `pnpm format`, `pnpm format:check`, `pnpm lint`.
- Fastify decides whether a conversation may happen and owns the Evidence; the worker re-checks admission on each job and writes transcripts back through the API.
- Providers are chosen by API-owned voice profiles. Never add a provider fallback or automatic model switch; a failure must stay attributable to the setup in use.

## Behavior changes need tests first

When changing instructions, tool descriptions, or handoffs, write the tests for the desired behavior first and iterate until they pass; do not guess. Tests use the `.test.ts` suffix and run with `pnpm test`. [Testing guide](https://docs.livekit.io/agents/start/testing/).

Voice is latency-sensitive: prefer [handoffs](https://docs.livekit.io/agents/build/workflows/) that keep each LLM request's context and tools small over one long multi-phase prompt.

## LiveKit documentation

The SDK changes quickly, and remembered API shapes are often wrong. Check current documentation before using an API, and confirm a feature exists in the Node.js SDK, not only in Python.

- CLI: `lk docs` (CLI 2.15.0 or newer). Run `lk docs <command> --help` first; prefer `overview` and `get-page` to `search`, and `search` to `code-search`.
- MCP server: `https://docs.livekit.io/mcp` (Streamable HTTP).
