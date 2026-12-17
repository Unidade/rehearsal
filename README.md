# Rehearsal

Requirements-elicitation practice with a simulated Stakeholder. An Instructor authors a **Room** (scenario, Stakeholder, schedule, Activities); each Student interviews the Stakeholder by voice or text against a server-held clock, answers the Activities and submits **Evidence** for review. Terms are defined in [CONTEXT.md](CONTEXT.md).

## How it works

```mermaid
flowchart LR
  instructor(["Instructor"])
  student(["Student"])
  web["Web app<br/>in the browser"]
  server["Rehearsal server<br/>rules, timer, records"]
  db[("Database")]
  voice["Voice room"]
  stakeholder["AI Stakeholder"]
  ai["AI services<br/>listen, think, speak"]

  instructor -->|"creates Rooms,<br/>reviews answers"| web
  student -->|"interviews,<br/>answers Activities"| web
  web <-->|"actions and updates"| server
  server --- db
  web <-->|"live voice"| voice
  voice <--> stakeholder
  stakeholder --- ai
  stakeholder -->|"saves the transcript"| server

  classDef person fill:#fef3c7,stroke:#d97706,color:#000
  classDef app fill:#dbeafe,stroke:#2563eb,color:#000
  classDef aiPart fill:#ede9fe,stroke:#7c3aed,color:#000
  class instructor,student person
  class web,server,db,voice app
  class stakeholder,ai aiPart
```

1. **Prepare.** The Instructor creates a Room in the web app: who the Stakeholder is, what they know, the deadline and the Activities.
2. **Practise.** The Student starts the Rehearsal and talks to the AI Stakeholder by voice or text. The server keeps the timer and decides what is allowed.
3. **Record and review.** Every turn and answer is saved as Evidence, which the Instructor reviews and comments on.

The server is the single source of truth; the browser only shows what it allows. The [architecture guide](docs/architecture.md) covers the technical design.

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
