# Rehearsal

Requirements-elicitation practice with a simulated Stakeholder. An Instructor authors a **Room** (scenario, Stakeholder, schedule, Activities); each Student interviews the Stakeholder by voice or text against a server-held clock, answers the Activities and submits **Evidence** for review. Terms are defined in [CONTEXT.md](CONTEXT.md).

## Architecture

```mermaid
flowchart LR
  spa["Browser SPA<br/>React, TanStack Router, Three.js"]

  subgraph host["Docker Compose host"]
    proxy["proxy: Caddy<br/>production only"]
    api["api: Fastify<br/>auth, domain rules, AI, SSE"]
    db[("/data<br/>SQLite + media")]
    livekit["livekit: LiveKit server"]
    agent["agent: LiveKit Agents worker"]
    backup["backup: Litestream<br/>optional"]
  end

  subgraph providers["External services"]
    deepseek["DeepSeek"]
    deepgram["Deepgram"]
    fish["Fish Audio"]
    r2[("Cloudflare R2")]
  end

  spa -->|"HTTPS /api, SSE / WSS"| proxy
  proxy --> api
  proxy --> livekit
  spa <-->|"WebRTC media"| livekit
  api --> db
  api -->|"rooms, dispatch"| livekit
  api -->|"typed replies, drafts, previews"| deepseek & fish
  agent -->|"joins rooms"| livekit
  agent -->|"context, transcript"| api
  agent --> deepgram & deepseek & fish
  db -.-> backup -.-> r2
```

Fastify is the single authority: it serves the SPA and `/api` on one origin and owns auth, lifecycle, clocks, AI calls and SQLite. Voice runs in a LiveKit room that the API opens and dispatches the Agent into. The [architecture guide](docs/architecture.md) traces a request and a voice turn through the code.

## Quick start

Requires Docker, the Node and pnpm versions in [package.json](package.json) `devEngines`, and the private `.env.keys` in the repository root.

```sh
pnpm install                          # also installs git hooks
pnpm compose up -d livekit            # local LiveKit
pnpm --filter @rehearsal/api setup    # migrate, create the dev Instructor
pnpm dev                              # API, web and Agent; open http://localhost:5173
```

`pnpm verify` is the push gate. Always use `pnpm compose`, never bare `docker compose`, which passes ciphertext to services.

## Repository

| Path | Contents |
| --- | --- |
| [`apps/api`](apps/api/README.md) | Fastify server, Drizzle schema and migrations, domain modules, account CLI. |
| [`apps/web`](apps/web/README.md) | Vite SPA and the browser API client. |
| [`apps/agent`](apps/agent/README.md) | Voice worker that speaks as the Stakeholder. |
| `packages/shared` | Zod contracts and wire error codes shared by API and web. |
| `deploy/` | Production, smoke-test and backup Compose files, Caddy and LiveKit config. |
| [`docs/`](docs/README.md) | Architecture, lifecycle, data model, [deployment](docs/deployment.md) and decisions. |
