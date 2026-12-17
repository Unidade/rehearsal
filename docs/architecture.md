# Architecture guide

How a request and a voice turn move through the code. Product rules are in [the lifecycle](rehearsal-lifecycle.md), tables in [the data model](data-model.md), and terms in [CONTEXT.md](../CONTEXT.md).

## Processes

| Process | Role |
| --- | --- |
| `api` (`apps/api`) | Serves the SPA, media and `/api`. Owns auth, lifecycle, clocks, AI orchestration and SQLite. |
| `agent` (`apps/agent`) | LiveKit Agents worker `tcc-agent`. Speaks as the Stakeholder; no inbound port. |
| `livekit` | Single-node LiveKit server. No TURN, no Redis. |
| `proxy`, `backup` | Production Caddy and optional Litestream. See [deployment](deployment.md). |

## A browser request

```mermaid
flowchart LR
  call["web src/api/{domain}.ts"] --> client["lib/api-client.ts"]
  client -->|"same-origin /api"| route["modules/{entity}/{entity}.routes.ts"]
  route --> service["{entity}.service.ts"]
  service --> repo["{entity}.repository.ts"]
  repo --> sqlite[("SQLite")]
  service -->|"Result"| transport["transport/replyWithDomainResult"]
  transport --> client
```

- `lib/api-client.ts` is the browser's only `fetch`. It parses every answer with the `@rehearsal/shared` contract and returns a result value.
- `app.ts` autoloads `plugins/app/` (database, auth, rate limits, SSE, reconciler, SPA serving, error handler), then `routes/api/index.ts` mounts one route plugin per module.
- Routes validate and authorize; services enforce rules and return Better Result tagged errors; pure transitions live in `<entity>-lifecycle.ts`; provider calls stay outside transactions.
- `transport/` maps each module's errors exhaustively to stable HTTP codes.

Read next: [modules](../apps/api/src/modules/README.md), [transport](../apps/api/src/transport/README.md).

## A voice session

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as API
  participant L as LiveKit
  participant W as Agent
  participant P as Providers

  B->>A: POST /api/rehearsals/:id/live-attachment
  A->>L: create room, dispatch tcc-agent with session token
  A-->>B: LiveKit URL and participant token
  L->>W: job
  W->>A: GET /api/live-agent/session
  A-->>W: prompt, pinned speech pipeline, transcript
  B->>L: join, publish microphone
  loop each turn
    L->>W: Student audio
    W->>P: Deepgram, DeepSeek, Fish Audio
    W->>L: Stakeholder audio and transcript
    W->>A: POST /api/live-agent/session/messages
  end
  A-->>B: SSE invalidation, browser refetches
```

- One durable attempt per Rehearsal; browsers attach and detach without ending it ([ADR 0003](adr/0003-durable-rehearsal-live-sessions.md)).
- Publication pins an immutable speech pipeline; there is no provider fallback ([ADR 0006](adr/0006-recorded-live-session-setups-and-failures.md)).
- The session token travels in the dispatch, never room metadata; Caddy hides `/api/live-agent/*`.
- A failure ends the attempt, not the Rehearsal. Typed turns fall back to `POST /api/rehearsals/:id/messages`.

Read next: [Agent](../apps/agent/README.md), [live diagnostics](live-diagnostics.md).

## State and updates

Transitions derive from stored timestamps and are applied by each Student command and a 30-second reconciler. Each transition appends a journal event in the same transaction; SSE sends invalidations and the browser refetches snapshots ([ADR 0002](adr/0002-server-authoritative-rehearsal-time-and-events.md)). SQLite and `media/` share the `/data` volume; migrations run at API start.
