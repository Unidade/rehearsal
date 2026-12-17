# Architecture and remaining work

Rehearsal uses one server authority and a browser SPA. Product rules live in [the lifecycle](rehearsal-lifecycle.md), and vocabulary in [CONTEXT.md](../CONTEXT.md).

## Architecture

```text
Browser SPA ──same origin──▶ Fastify ──▶ SQLite
   │                           ├─▶ DeepSeek (typed turns, prompt authoring)
   │                           ├─▶ Fish Audio (authoring voice previews)
   │                           └─▶ LiveKit server API (rooms, dispatch)
   └──WebRTC──▶ LiveKit ──▶ Agent ──token──▶ Fastify /api/live-agent/*
                              └─▶ Deepgram / DeepSeek / Fish Audio
```

The deployed processes are `api`, `agent`, and `livekit`. The optional Litestream sidecar replicates SQLite to Cloudflare R2 every minute. Fastify uses only the local database. See [database backups](deployment.md#database-backups). Fastify serves the Vite/TanStack Router build and approved media through digest URLs. Catalog sources ship in `apps/api/public/rehearsal/`; imported bytes persist beside SQLite in `media/`. See [SPA serving](adr/0004-fastify-serves-spa.md).

## Ownership boundaries

- Fastify owns authentication, authorization, lifecycle transitions, clocks, AI orchestration, and persistence. The browser renders server capabilities and owns temporary editing and transport presentation state.
- SQLite persistence uses Drizzle schemas and generated migrations. The pt-BR model uses relational ownership, immutable catalog versions and persistent structural guards. The baseline installs the current model into an empty database. See [the data model](data-model.md).
- Expected domain failures use Better Result v3 tagged errors inside Fastify modules. The transport seam maps them exhaustively to stable HTTP errors.
- `@rehearsal/shared/contracts/<domain>` contains validated JSON request/response shapes and wire error codes. It does not expose Result classes, provider SDKs, Drizzle, or Fastify to the browser.
- LiveKit Agents owns speech recognition, turn handling, synthesis, and live transcript writes. The API pins each Published Room to an immutable Speech Profile version; attempts resolve it through their Rehearsal. Retries remain within the configured provider; there is no runtime provider fallback. See [durable acquisition](adr/0003-durable-rehearsal-live-sessions.md), [model calls](adr/0005-deepseek-language-model.md), and [voice failures](adr/0006-recorded-live-session-setups-and-failures.md).
- Web Locks and targeted BroadcastChannel handoffs coordinate browser tabs only. They do not replace server authorization or provide cross-device exclusivity.
- SSE carries durable journal invalidations and replay cursors. The browser refreshes server snapshots rather than deriving lifecycle transitions from events.
- Each browser draft or runtime has one framework-free owner bound by a thin hook, such as the Activity workspace and the LiveAgent conversation runtime. Owners keep unsaved edits and transport state apart from server data, and apply an asynchronous completion only while its request, draft revision, or connection generation is still current.

## Remaining work

Data modelling work:

- Align email identity across Better Auth, provisioning and database uniqueness; verify case variants through account creation and sign-in.
- Audit runtime validation for JSON columns. `json_valid` establishes syntax, while document shape belongs to the owning domain; add database shape checks where useful.
- Use semantic names for new constraints. Evaluate SQLite STRICT support in the installed Drizzle generator before changing type enforcement; retain domain CHECKs and validate fresh installation with SQLite integrity and foreign-key checks.

Performance changes start from a measured baseline on a running system: record the workload, the boundary measured, the baseline, and a success threshold, then change one demonstrated bottleneck at a time and repeat the same workload. The candidates are SSE invalidation bursts and the full-workspace refreshes they cause, long transcripts under streaming updates, journal polling as concurrent streams grow (each open stream polls independently), and Instructor Evidence reads that load responses per Rehearsal and filter the transcript in memory. Keep the refresh coalescer and durable journal replay; an in-process emitter may speed up notification but must not replace replay.

Validate these boundaries in a running environment:

- Inject STT, LLM, TTS, and refused/stalled transcript-write failures in a running session. Confirm browser feedback, persisted failure, ended attempt, and an explicit retry that creates a new attempt without repeating the greeting.
- Measure Fish Audio idle-to-speech recovery, including closed pooled websocket retries and their latency. Keep the interruption/closed speech queue workaround narrow.
- Validate prompt generation against the deployment provider, including nonempty JSON and schema acceptance. Measure long histories, concurrent Students, and first browser-played audio; [component measurements](research/live-agent-performance/README.md) do not establish browser latency.
- Exercise the LiveAgent conversation in a real browser across StrictMode remounts, navigation, finalization, tab takeover, pagehide/pageshow and BFCache, sleep and visibility restoration, interrupted connections, autoplay recovery, text-only Rooms, and process crash. Its runtime tests cover these races with a fake Room, not browser behavior. Test physical microphone capture and audible playback separately from simulated-device checks.
- Send typed messages in a running LiveKit session and confirm each reaches "Registrada" through the Agent's acknowledgement, including identical text sent twice and a send during a dropped connection.
- Author, edit, and publish a Room in a browser through the draft editor, including Activity reordering, a validation failure that keeps the draft, and AI generation while fields are being edited or the voice changes.
- Mount the authoring preview beside a practice scene in a real browser: change and break preview assets, unmount either scene, and confirm the other keeps its configuration, readiness, and speech.
- Review a completed Rehearsal while its Student has the workspace open in a browser, and confirm the per-response feedback and the "Parecer do instrutor" card appear without a reload. Review one still in progress and confirm the Student sees nothing until it is read-only, and that the dashboard's "feedback disponível" link then lands on the card.
- Check the migrated form fields and selects in running Instructor and Student screens with a screen reader and text zoom: draft editing, Evidence grading, the student filter, settings and the microphone choice. Browser tests cover them in isolation, not inside their pages.
- Exercise Sheet interactions on mobile browsers with screen readers, software keyboards, text zoom, reduced motion, detent gestures, and rotation.
- Exercise durable acquisition with independent API processes against a file database before claiming multi-process concurrency validation.

## Verification

Run `pnpm verify` before pushing. Adding `format:check` to the gate depends on repository-wide formatting. The web suite includes a [browser project](../apps/web/README.md#checks) that renders shared components in headless Chromium; install it once per machine with `pnpm --filter @rehearsal/web exec playwright install chromium`.

Follow [deployment and recovery](deployment.md) for service checks and [live diagnostics](live-diagnostics.md) for conversation failures. Test voice previews and draft generation separately. Provider authorization failures return HTTP 503 and leave manual authoring available.

Provision dedicated accounts with the [account CLI](../apps/api/scripts/README.md) and exercise sign-in, Room entry, explicit Start, typed and voice interaction, local Activity editing, final submission, Instructor review, and SSE reconnect replay. Automated checks do not establish physical device behavior or provider reliability.
