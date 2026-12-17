# Remaining work

Open engineering work and the checks automated tests cannot make. How the system works is in [the architecture guide](architecture.md); web component migration is tracked in [web components](web-components.md).

## Data model

- Align email identity across Better Auth, provisioning and database uniqueness; verify case variants through account creation and sign-in.
- Audit runtime validation for JSON columns. `json_valid` establishes syntax, while document shape belongs to the owning domain; add database shape checks where useful.
- Use semantic names for new constraints. Evaluate SQLite STRICT support in the installed Drizzle generator before changing type enforcement; retain domain CHECKs and validate fresh installation with SQLite integrity and foreign-key checks.

## Performance

Performance changes start from a measured baseline on a running system: record the workload, the boundary measured, the baseline, and a success threshold, then change one demonstrated bottleneck at a time and repeat the same workload. The candidates are SSE invalidation bursts and the full-workspace refreshes they cause, long transcripts under streaming updates, journal polling as concurrent streams grow (each open stream polls independently), and Instructor Evidence reads that load responses per Rehearsal and filter the transcript in memory. Keep the refresh coalescer and durable journal replay; an in-process emitter may speed up notification but must not replace replay.

## Running-environment validation

Automated tests use fakes for LiveKit, providers and devices. Validate these boundaries against a running stack:

- Inject STT, LLM, TTS, and refused/stalled transcript-write failures in a running session. Confirm browser feedback, persisted failure, ended attempt, and an explicit retry that creates a new attempt without repeating the greeting.
- Measure Fish Audio idle-to-speech recovery, including closed pooled websocket retries and their latency. Keep the interruption/closed speech queue workaround narrow.
- Validate prompt generation against the deployment provider, including nonempty JSON and schema acceptance. Measure long histories, concurrent Students, and first browser-played audio; [component measurements](research/live-agent-performance/README.md) do not establish browser latency.
- Exercise the LiveAgent conversation in a real browser across StrictMode remounts, navigation, finalization, tab takeover, pagehide/pageshow and BFCache, sleep and visibility restoration, interrupted connections, autoplay recovery, text-only Rooms, and process crash. Its runtime tests cover these races with a fake Room, not browser behavior. Test physical microphone capture and audible playback separately from simulated-device checks.
- Send typed messages in a running LiveKit session and confirm each reaches "Registrada" through the Agent's acknowledgement, including identical text sent twice and a send during a dropped connection.
- Author, edit, and publish a Room in a browser through the draft editor, including Activity reordering, a validation failure that keeps the draft, and AI generation while fields are being edited or the voice changes.
- Mount the authoring preview beside a practice scene in a real browser: change and break preview assets, unmount either scene, and confirm the other keeps its configuration, readiness, and speech.
- Review a completed Rehearsal while its Student has the workspace open in a browser, and confirm the per-response feedback and the "Parecer do instrutor" card appear without a reload. Review one still in progress and confirm the Student sees nothing until it is read-only, and that the dashboard's "feedback disponível" link then lands on the card.
- Exercise Sheet interactions on mobile browsers with screen readers, software keyboards, text zoom, reduced motion, detent gestures, and rotation.
- Exercise durable acquisition with independent API processes against a file database before claiming multi-process concurrency validation.
- Evaluate Stakeholder role-play against the deployment provider with human review; the [prompting research](research/role-play-agent-prompting.md) is a design input, not evidence of effectiveness.

## Verification

Run `pnpm verify` before pushing. Adding `format:check` to the gate depends on repository-wide formatting.

Follow [deployment and recovery](deployment.md) for service checks and [live diagnostics](live-diagnostics.md) for conversation failures. Test voice previews and draft generation separately. Provider authorization failures return HTTP 503 and leave manual authoring available.

Provision dedicated accounts with the [account CLI](../apps/api/scripts/README.md) and exercise sign-in, Room entry, explicit Start, typed and voice interaction, local Activity editing, final submission, Instructor review, and SSE reconnect replay. Automated checks do not establish physical device behavior or provider reliability.
