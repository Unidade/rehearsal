# @rehearsal/agent — the live voice worker

The process that speaks as the stakeholder during a Rehearsal.

It is a [LiveKit Agents](https://docs.livekit.io/agents/) worker: it holds no
inbound port, dials out to LiveKit, registers under the agent name
`tcc-agent`, and waits to be dispatched. The API is what dispatches it, and the
API is the only authority on whether a conversation may happen at all — the
worker re-checks that on every job and refuses the ones that are closed.

## Pipeline

Each Published Room pins an immutable Speech Profile version in the API. Every
attempt resolves that configuration through its Rehearsal and Room, including
reconnects and retries. Catalog updates do not alter a published experience;
there are no provider fallbacks or per-attempt overrides. The worker builds
every stage from the session context in `createLiveAgentSpeechPipeline` and
reports its installed LiveKit package versions once on the attempt.

| Stage             | Provider                             | Credential          |
| ----------------- | ------------------------------------ | ------------------- |
| Speech to text    | Deepgram                             | `DEEPGRAM_API_KEY`  |
| Stakeholder reply | DeepSeek, OpenAI-compatible API      | `DEEPSEEK_API_KEY`  |
| Text to speech    | Fish Audio `s3-pro-free`             | `FISH_API_KEY`      |
| Voice activity    | Silero VAD, bundled — no credential  | —                   |

The API selects the voice profile when a Room is published. Version 2 uses `s3-pro-free` for previews and live speech. Existing Rooms keep their pinned pipeline. Verify account limits with Fish before deployment.

DeepSeek is reached through `@livekit/agents-plugin-openai` pointed at
`https://api.deepseek.com`, with thinking disabled on every request: DeepSeek
enables it by default, and its reasoning tokens would delay every spoken reply.
The API's typed replies read the same key under the same name. See
[ADR 0005](../../docs/adr/0005-deepseek-language-model.md).

## Failures

A non-recoverable SDK error, a startup error, or a transcript turn the API
could not store ends the attempt. The worker publishes the stable code and
stage on `rehearsal.live_agent.failure` for the browser, waits for transcript
writes already queued, and reports the stage, code, whether the Stakeholder had
begun speaking the reply, and a correlation id to the API. The API records the
failure against the attempt and ends the attempt; the worker logs the stable code and correlation id. The Rehearsal and its Evidence are
untouched, and the Student's retry starts a new attempt.

Transcript writes go one at a time and are not retried by the worker. After the
first rejected write, later turns are skipped rather than stored after a gap.
Waiting for queued writes, on failure or at close, is bounded to twelve seconds to allow one ten-second API timeout. The queue accepts up to 64 unsettled writes. Overflow ends the attempt and drains the accepted prefix. Any turns still unwritten when it ends are logged and counted.

Each Rehearsal closes with one `live agent session metrics` log line. It holds
latency for provider stages and transcript appends, appends by outcome (stored,
revoked, failed, skipped), recoverable provider errors by stage and code, turns
unwritten at close, and the failure's correlation id when there was one. It
contains no transcript text or provider messages.

## Running it

From the repository root, because the lockfile and the shared secrets both live
there:

```sh
pnpm install
pnpm dev                 # every app, this worker included
pnpm env:check           # check every .env against its Dotenv.toml
```

This app alone:

```sh
pnpm --filter @rehearsal/agent dev
```

The worker needs a LiveKit server to register with. `pnpm compose up livekit`
brings up the self-hosted one the rest of the stack uses.

## Configuration

The committed `apps/agent/.env` contains worker configuration; the committed root `.env` contains encrypted provider credentials. Restore the gitignored root `.env.keys` to decrypt them. Scripts layer optional `apps/agent/.env.local`, then `apps/agent/.env`, then the root `.env` through dotenvx; earlier files take precedence. `.env.local` is only for optional host overrides and contains no secrets. Do not replace the committed configuration by copying an example file.

Missing configuration fails in two different ways on purpose. The LiveKit
credentials are what let the worker register at all, so a missing one is fatal
at startup. The provider keys are read per session, so a worker missing one
still starts, registers, and reports the gap against the Rehearsal that needed
it — naming the variable and what it is for, rather than surfacing whatever
`apiKey is required` the provider SDK throws.

## Layout

| Path                   | What it holds                                                        |
| ---------------------- | -------------------------------------------------------------------- |
| `src/main.ts`          | Entrypoint. Env layering, job admission, session lifecycle. Keep this name — the Dockerfile runs it. |
| `src/agent.ts`         | The stakeholder agent itself: instructions and replayed transcript.  |
| `src/live-agent-speech-pipeline.ts` | Builds every stage from the Published Room's pinned speech configuration. |
| `src/live-agent-failure.ts` | Classifies provider failures and attributes them to a stage. |
| `src/live-agent-runtime.ts` | Reads the installed package versions reported for each attempt. |
| `src/api-client.ts`    | Reads session context, writes transcript turns, reports runtime and failure. |
| `src/environment.ts`   | Which variables are needed, when, and what each one is for.          |
| `src/job-metadata.ts`  | Parses the dispatch metadata carrying the session token.             |
| `src/live-agent-greeting.ts` | Speaks the opening line once the Student has joined the room. |
| `src/live-agent-transcript-order.ts` | Holds turns reported while the Stakeholder speaks and releases them in conversation order. |
| `src/live-agent-transcript-writer.ts` | Writes released turns one at a time, latches the first failed append, and bounds the wait for queued writes. |
| `src/live-agent-language-model.ts` | The DeepSeek language model, with thinking disabled. |

The Agent is dispatched before the Student's browser joins, so it waits for
that participant before speaking the Instructor's opening line. LiveKit
delivers a transcription text stream only to participants present when it
opens; a greeting spoken earlier would play but never reach the Student's live
transcript. A reconnecting Agent whose transcript already has turns does not
greet again.

The SDK reports a reply only when it stops speaking, stamped with the moment it
started, while a Student turn is reported on arrival. Because stored messages
are append-only, turns reported while the Stakeholder speaks are held and
written in `createdAt` order once it stops, so a question typed during a reply
is stored after that reply.

The session credential arrives in the job dispatch, never in room metadata:
room metadata is broadcast to every participant, the Student's browser
included.

## Checks

Live provider benchmarks and network attribution are documented in
[LiveAgent performance measurements](../../docs/research/live-agent-performance/README.md).
Run `pnpm measure:performance`, `pnpm measure:hops`, and `pnpm measure:sdk-baseline`
from this workspace to repeat the component measurements. They use real providers
and isolated LiveKit rooms, and the hop benchmark requires ffmpeg.

```sh
pnpm test
pnpm lint
pnpm check-types
pnpm format:check
```

See `AGENTS.md` for the working guide, including how to reach current LiveKit
documentation.

The SDK speech handle links provider timing events to a best-effort participant attribute. See [live diagnostics](../../docs/live-diagnostics.md) for the measured boundaries and limits. A failure attribute also carries the same correlation UUID sent to Fastify. Registration health alone cannot establish provider availability.

### Measuring microphone conditions with Silero

From the repository root, run `pnpm --filter @rehearsal/agent test live-agent-voice-activity-detection.test --silent=false --reporter=verbose`. This runs the bundled model offline. The SDK decodes a Portuguese greeting into mono 24 kHz audio. Each case starts a fresh detector stream, sends 10 ms frames and reports detector timestamps in milliseconds. Delays are relative to the boundaries of the decoded clip, including its own quiet sections.

| Input | Observed start delay | Observed end delay |
| --- | ---: | ---: |
| Clean | 140 ms | 520 ms |
| Shifted by half a frame | 135 ms | 515 ms |
| Speech with seeded noise | 172 ms | 552 ms |
| Gain reduced by 20 dB | 236 ms | 584 ms |
| Gain reduced by 35 dB | 1068 ms | 584 ms |
| Gain reduced by 50 dB | Missed | — |
| Attenuated playback plus a delayed copy, no Student | 236 ms | 648 ms |

A 250 ms gap within the clip stayed inside one speech interval. An 850 ms pause between repetitions produced separate intervals. Hum, seeded broadband noise and synthetic clicks alone produced no starts. The quietest inputs and simulated speaker leakage are diagnostic cases so improvements can change their outcomes. The leakage probe bypasses acoustic echo cancellation. Detection there indicates an interruption risk, without proving that a physical speaker caused a false interruption.

Deepgram Flux supplies turn boundaries. Silero supplies speech activity for interruption handling. Compare these measurements with Agent and browser diagnostics before changing either stage. Detector timestamps alone cannot establish syllable clipping, final transcript accuracy or playback latency.
