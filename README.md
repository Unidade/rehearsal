# Rehearsal

Rehearsal is a practice environment for requirements elicitation. An Instructor authors a **Room**: a scenario with a simulated Stakeholder, a schedule and a set of Activities. Each Student enters the Room, interviews the Stakeholder by voice or text against a server-held clock, answers the Activities and submits. The Instructor then reviews the transcript and answers as **Evidence**.

The terms in bold are defined in [CONTEXT.md](CONTEXT.md) and used the same way in code, UI and docs.

## Architecture

```mermaid
flowchart LR
  subgraph browser["Browser"]
    spa["Web SPA<br/>React, TanStack Router, Three.js avatar"]
  end

  subgraph host["Docker Compose host"]
    proxy["proxy: Caddy<br/>production only"]
    api["api: Fastify<br/>auth, domain rules, AI orchestration, SSE"]
    db[("/data volume<br/>SQLite + media/")]
    livekit["livekit: LiveKit server<br/>WebRTC SFU"]
    agent["agent: LiveKit Agents worker<br/>speech to text, reply, speech"]
    backup["backup: Litestream<br/>optional"]
  end

  subgraph providers["External services"]
    deepseek["DeepSeek<br/>language model"]
    deepgram["Deepgram<br/>speech to text"]
    fish["Fish Audio<br/>text to speech"]
    r2[("Cloudflare R2")]
  end

  spa -->|"HTTPS: SPA, /api, SSE"| proxy
  spa -->|"WSS signalling"| proxy
  proxy --> api
  proxy --> livekit
  spa <-->|"WebRTC media<br/>7881/tcp, 7882/udp"| livekit

  api --> db
  api -->|"rooms, agent dispatch"| livekit
  api -->|"typed replies, prompt drafts"| deepseek
  api -->|"voice previews"| fish

  agent -->|"registers, joins rooms"| livekit
  agent -->|"session context, transcript<br/>/api/live-agent/*"| api
  agent --> deepgram
  agent --> deepseek
  agent --> fish

  db -.->|"WAL"| backup
  backup -.->|"replication"| r2
```

- **One authority.** Fastify (`apps/api`) owns sign-in, authorization, every lifecycle transition, clocks, AI calls and persistence. The browser renders what the server allows and never decides a transition.
- **One origin.** Fastify serves the built SPA, approved media and `/api` from the same origin, so the session cookie authenticates every call and no CORS is needed.
- **Voice runs beside, not through, the API.** The browser and the Agent meet in a LiveKit room. The API opens that room, dispatches the Agent with a scoped session token, and stores each transcript turn the Agent reports.
- **Durable state, simple storage.** SQLite through Drizzle holds the domain, a transactional event journal and digest-addressed media references. Server-sent events tell open pages to refetch, rather than carrying state.
- **Three services.** `api`, `agent` and `livekit` run under Docker Compose. Production adds Caddy for TLS; Litestream replication to R2 is optional.

The [architecture guide](docs/architecture.md) follows a request and a voice turn through the code.

## Quick start

You need Docker, the Node and pnpm versions pinned in [package.json](package.json) (`devEngines`), and the private `.env.keys` file in the repository root to decrypt the committed credentials.

```sh
pnpm install                              # also installs the git hooks
pnpm compose up -d livekit                # self-hosted LiveKit for local voice
pnpm --filter @rehearsal/api setup        # migrate SQLite, create the dev Instructor
pnpm dev                                  # API, web and Agent in watch mode
```

Open <http://localhost:5173>. Vite serves the SPA and proxies `/api` and `/assets` to the API on port 3001. Add Students with the [account CLI](apps/api/scripts/README.md).

To run the whole stack as it ships, use `pnpm compose up -d --build --wait` and open <http://localhost:3001>. Always go through `pnpm compose`: bare `docker compose` passes encrypted values to the services.

## Repository

| Path | Contents |
| --- | --- |
| [`apps/api`](apps/api/README.md) | Fastify server, Drizzle schema and migrations, domain modules, account CLI. |
| [`apps/web`](apps/web/README.md) | Vite SPA: routes, workspace, avatar scene, browser API client. |
| [`apps/agent`](apps/agent/README.md) | LiveKit Agents voice worker that speaks as the Stakeholder. |
| `packages/shared` | Zod request/response contracts and wire error codes shared by API and web. |
| `tooling/oxlint-anti-slop` | Shared lint rules. |
| `deploy/` | Production overlay, Caddy, LiveKit, smoke-test and backup Compose files. |
| `scripts/` | Deployment checks and the commit-message hook. |
| [`docs/`](docs/README.md) | Architecture, lifecycle, data model, operations and decisions. |

## Everyday commands

| Command | Purpose |
| --- | --- |
| `pnpm dev` | Run every app in watch mode. |
| `pnpm verify` | The push gate: env checks, secret scan, lint, types, tests and build. |
| `pnpm test`, `pnpm lint`, `pnpm check-types` | Individual checks through Turborepo. |
| `pnpm --filter @rehearsal/api db:generate` | Generate a migration after a schema change. |
| `pnpm env:set NAME` | Add or rotate an encrypted credential. |
| `pnpm compose …` | Docker Compose with decrypted credentials. |
| `pnpm compose:production …` | The same with the hardened production overlay. |
| `pnpm deploy:check` | Probe a running deployment from the browser's side. |

## Documentation

Start at the [documentation index](docs/README.md). The [deployment guide](docs/deployment.md) covers production, backups and recovery. Contributors and coding agents also follow [AGENTS.md](AGENTS.md).
