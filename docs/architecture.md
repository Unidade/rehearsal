# Architecture guide

This guide follows the system the way an engineer meets it: the processes, a browser request, a voice turn, live updates and storage. Each section ends where to read next. Product rules are in [the lifecycle](rehearsal-lifecycle.md); terms are in [CONTEXT.md](../CONTEXT.md).

## Processes

| Process | Code | Role | Talks to |
| --- | --- | --- | --- |
| `api` | `apps/api` | Fastify. Serves the SPA, media and `/api`; owns auth, domain rules, clocks, AI orchestration and SQLite. | SQLite, LiveKit server API, DeepSeek, Fish Audio. |
| `agent` | `apps/agent` | LiveKit Agents worker named `tcc-agent`. Speaks as the Stakeholder. Opens no inbound port. | LiveKit, the API's `/api/live-agent/*`, Deepgram, DeepSeek, Fish Audio. |
| `livekit` | `deploy/livekit.yaml` | Single-node LiveKit server: signalling on 7880, media on 7881/tcp and 7882/udp. No TURN, no Redis. | Browsers, the Agent. |
| `proxy` | `deploy/Caddyfile` | Production only. TLS for the app and LiveKit host names; hides `/api/live-agent/*`. | `api`, `livekit`. |
| `backup` | `deploy/compose.backup.yaml` | Optional Litestream sidecar replicating SQLite to Cloudflare R2. | The data volume, R2. |

The browser loads the SPA from Fastify and calls only its own origin, except for WebRTC, which goes directly to LiveKit. See [ADR 0004](adr/0004-fastify-serves-spa.md).

## A browser request

```mermaid
flowchart LR
  call["src/api/{domain}.ts"] --> client["lib/api-client.ts<br/>fetch + contract parse"]
  client -->|"same-origin /api"| hooks["plugins/app<br/>auth, cache, limits"]
  hooks --> route["modules/{entity}/{entity}.routes.ts<br/>validate, authorize"]
  route --> service["{entity}.service.ts<br/>domain rules, Result"]
  service --> repo["{entity}.repository.ts<br/>Drizzle, transaction"]
  repo --> sqlite[("SQLite")]
  service -->|"Ok / tagged Err"| transport["transport/<br/>replyWithDomainResult"]
  transport --> client
```

1. **Browser.** A screen calls a function in `apps/web/src/api/`. Only `apps/web/src/lib/api-client.ts` calls `fetch`; it parses every answer with the shared Zod contract from `@rehearsal/shared/contracts/<domain>` and returns a result value instead of throwing.
2. **Boot.** `apps/api/src/server.ts` builds the app from `app.ts`, which registers third-party plugins, autoloads `src/plugins/app/` (database, authentication, rate limits, SSE streams, the lifecycle reconciler, SPA serving, the error handler) and then `src/routes/`.
3. **Route.** `src/routes/api/index.ts` mounts one route plugin per module. A route validates input against the contract, checks the actor's role and calls one service function.
4. **Domain.** Services enforce the rules. Pure transitions and clock maths live in `<entity>-lifecycle.ts`. Expected failures are Better Result tagged errors, never exceptions. Repositories run Drizzle queries; writes go through a serialized transaction helper, and provider calls stay outside transactions.
5. **Reply.** `replyWithDomainResult` in `src/transport/` returns the success value through the route's response schema or maps the error, exhaustively, to a stable HTTP code from the module's `<entity>.http.ts`.

Read next: [modules](../apps/api/src/modules/README.md), [transport](../apps/api/src/transport/README.md), [browser API operations](../apps/web/src/api/README.md).

## A voice session

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser
  participant A as API (Fastify)
  participant L as LiveKit
  participant W as Agent worker
  participant P as Providers

  B->>A: POST /api/rehearsals/:id/live-attachment
  A->>A: authorize Student, claim the attempt in SQLite
  A->>L: create room, dispatch tcc-agent with a session token
  A-->>B: LiveKit URL, participant token, liveSessionId
  L->>W: job with dispatch metadata
  W->>A: GET /api/live-agent/session (token)
  A-->>W: Stakeholder prompt, pinned speech pipeline, transcript so far
  B->>L: join room, publish microphone
  W->>B: opening line, once the Student is present
  loop each turn
    B->>L: Student audio
    L->>W: audio
    W->>P: Deepgram STT, DeepSeek reply, Fish Audio TTS
    W->>L: Stakeholder audio and transcription
    L->>B: audio and live transcript
    W->>A: POST /api/live-agent/session/messages
  end
  A-->>B: SSE invalidation, browser refetches the snapshot
```

- **One durable attempt per Rehearsal.** The attempt, its LiveKit room and the Agent dispatch belong to the server. Refreshing or navigating detaches a browser without ending the attempt; a replacement replays the stored transcript and keeps the clock. See [ADR 0003](adr/0003-durable-rehearsal-live-sessions.md).
- **Pinned pipeline.** Publishing a Room pins an immutable Speech Profile version: providers, models, voice, language and retry budgets. There is no runtime provider fallback. See [ADR 0005](adr/0005-deepseek-language-model.md) and [ADR 0006](adr/0006-recorded-live-session-setups-and-failures.md).
- **The token stays private.** The Agent's session token travels in the dispatch, never in room metadata, and the proxy never exposes `/api/live-agent/*`. Ending the attempt revokes it.
- **Failures end the attempt, not the Rehearsal.** The worker reports a stable code and stage; the Student retries into a new attempt without losing Evidence or time.
- **Typed turns** travel over the LiveKit connection while it is up and `POST /api/rehearsals/:id/messages` otherwise. A client id makes resends idempotent.

Read next: [Agent](../apps/agent/README.md), [live diagnostics](live-diagnostics.md).

## Time and live updates

- Fastify derives every transition from stored timestamps. Every Student read and command first applies due transitions in its own transaction, and a background reconciler materializes overdue Rehearsals every 30 seconds.
- Each transition and each Instructor review appends a typed journal event in the same transaction. `GET /api/rehearsals/:id/events` streams event ids as server-sent events; the browser refetches the snapshot and resumes with `Last-Event-ID` after a reconnect. Relational state, not the journal, is the source of truth.
- The browser anchors the server clock to monotonic time and counts down locally. At zero it locks input and asks for a fresh snapshot; it never completes a Rehearsal itself.

Read next: [the lifecycle](rehearsal-lifecycle.md), [ADR 0002](adr/0002-server-authoritative-rehearsal-time-and-events.md).

## Storage

- **SQLite** at `DATABASE_PATH` (`/data/rehearsal.sqlite` in containers) holds accounts, Rooms, Rehearsals, Evidence, voice attempts and journals. Tables use pt-BR names; code uses the English domain vocabulary.
- **Migrations** are generated by Drizzle Kit from the schemas in `apps/api/src/db/` plus structural triggers in `schema-guards.sql`. The API image applies them before starting the server.
- **Media.** Approved avatar and background files are copied into `media/` beside the database at startup, verified by SHA-256 and served under digest URLs with immutable caching. Back up the whole `/data` directory, not just the database.

Read next: [data model](data-model.md), [schema changes](../apps/api/README.md#schema-changes).

## Browser

- A static Vite build with file-based TanStack Router routes in `apps/web/src/routes/`. The root route resolves the session once per navigation; loaders only read.
- The Student workspace (`/student/rehearsal/:rehearsalId`) keeps the transcript, avatar stage and Activities mounted in one grid, so switching views never reconnects voice or reloads the scene.
- Each long-lived browser concern has one framework-free owner behind a thin hook, such as the Activity workspace or the LiveAgent conversation runtime. Owners keep unsaved drafts and connection state apart from server data and ignore late completions from an outdated request or connection.
- Web Locks and BroadcastChannel keep one active workspace tab per browser. This is a convenience, not authorization.

Read next: [web app](../apps/web/README.md), [frontend sitemap](frontend-sitemap.md), [web components](web-components.md).

## Ownership boundaries

- Fastify owns authentication, authorization, lifecycle transitions, clocks, AI orchestration and persistence. The browser owns only temporary edits and transport presentation.
- `@rehearsal/shared/contracts/<domain>` holds plain request/response schemas and wire error codes. It never exposes Result classes, provider SDKs, Drizzle or Fastify to the browser.
- Domain modules never import transport or routes. Provider clients sit behind narrow gateways that a Fastify plugin constructs once configuration and persistence are ready.
- The Agent owns speech recognition, turn-taking, synthesis and transcript reporting. The API decides whether a conversation may happen; the worker re-checks it for every job.

## Configuration

- The root `.env` is committed and holds credentials encrypted with dotenvx; `.env.keys`, which decrypts them, is private. App `.env` files hold plaintext settings only.
- Each `.env` has an adjacent `Dotenv.toml` declaring its variables. `pnpm env:check` validates them and `pnpm env:scan` looks for leaked secrets.
- Every script that needs credentials, including `pnpm compose`, runs under `dotenvx run`. Containers receive configuration only through Compose environment variables; images contain no env files.

## Quality gates

`pnpm verify` runs env checks, the secret scan, deployment-script tests and `turbo run lint check-types test build`. Lefthook runs it before push and lints staged files before commit. There is no hosted CI. Automated tests do not establish physical device behaviour or provider reliability; [remaining work](remaining-work.md) lists what still needs a running environment.
