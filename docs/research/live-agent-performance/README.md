# LiveAgent performance measurements

The production DeepSeek LiveKit adapter delivers first text in **1.054 s on average** on an established connection, and completes a short stakeholder reply in **1.521 s**. Fish delivers first SDK audio in **0.972 s** on a pooled websocket versus **1.922 s** on a newly opened websocket. Local LiveKit text transport is much smaller: **17 ms for a complete echo roundtrip**.

These are live provider measurements from the development host running Node 24.19.0 against the existing local Fastify and self-hosted LiveKit servers. They are component diagnostics, not a measurement of a remote Student's browser or the deployed worker's complete turn. The raw files retain runtime, collection boundaries, individual observations, connection reuse, failures, and token usage. Provider calls use the deployment credentials through dotenvx; credentials and generated stakeholder text are not recorded.

## Measured stages

All values are milliseconds. p95 uses the nearest-rank empirical percentile; with ten observations it is the maximum, not a reliable population tail estimate.

| Stage | Condition | Successful observations | Mean | p95 |
| --- | --- | ---: | ---: | ---: |
| Production SDK LLM first text | Default transport, after first request | 19 | 1,054 | 1,179 |
| Production SDK LLM complete text | Default transport, after first request | 19 | 1,521 | 1,679 |
| Instrumented SDK LLM first text | Fresh HTTPS connection | 10 | 1,347 | 2,254 |
| Instrumented SDK LLM first text | Warm sequence | 20 | 1,015 | 1,157 |
| Instrumented SDK LLM first text | After 15 s idle | 10 | 1,071 | 1,234 |
| Instrumented SDK LLM complete text | Warm sequence | 20 | 1,488 | 1,759 |
| Fish SDK first audio | Fresh websocket | 10 | 1,922 | 2,086 |
| Fish SDK first audio | Pooled websocket | 20 | 972 | 1,142 |
| Fish SDK first audio | After 15 s idle | 10 | 914 | 990 |
| Deepgram authenticated websocket ready | New stream | 10 | 756 | 1,077 |
| Deepgram final transcript after last input speech frame | Established stream | 10 | 821 | 898 |
| Deepgram end-of-turn after last input speech frame | Established stream | 10 | 821 | 898 |
| LiveKit participant join | New room/participant | 20 | 267 | 387 |
| LiveKit text echo roundtrip | Two native participants, established connection | 30 | 17 | 30 |

The first default SDK request is retained separately and is not used to establish a cold-start average. Instrumented warm LLM trials include one new connection followed by nineteen actual reuses. All ten idle LLM trials reused the HTTPS connection. Fish opened ten sockets during cold trials and none during warm or idle trials. No request retries or synthesis failures were observed. This idle interval does not establish behavior after longer idle periods.

The instrumented LLM transport uses Node HTTPS/1.1 through OpenAI's supported custom fetch seam, permitting socket timestamps. The production adapter otherwise stays unchanged, including thinking disabled and its recorded retry budget. Its separate unmodified-transport baseline is about 39 ms slower on average to first text. These sequential cohorts are not randomized paired samples; provider variation prevents attributing that difference solely to instrumentation.

## Network versus provider wait

TCP and TLS connection establishment are observed separately. They concern the network endpoint accepting the connection, which may be a CDN edge rather than the inference host. The remaining request/response wait includes network routing beyond that endpoint, edge/origin work, authentication, and queueing. It must not be called pure network RTT.

| Endpoint probe | Fresh connections | DNS-ready elapsed mean | TCP handshake mean | TLS handshake mean | Reused request to headers mean |
| --- | ---: | ---: | ---: | ---: | ---: |
| DeepSeek `/models`, unauthenticated HEAD | 11 | 24 ms | 49 ms | 56 ms | 484 ms, 9 samples |
| Fish `/`, HEAD | 11 | 3 ms | 51 ms | 57 ms | 224 ms, 9 samples |
| Deepgram `/`, HEAD | 20 | 22 ms | 217 ms | 218 ms | No reused sockets observed |
| Fastify `/api/health`, HEAD | 11 | 2 ms | <1 ms | HTTP | 2 ms, 9 samples |

DNS-ready elapsed includes request/socket scheduling and the OS resolver. New TCP connections do not flush OS DNS caches or disable TLS session resumption. Cold means a fresh connection, not an entirely cold operating system or provider cache. DeepSeek's first lookup is retained as an outlier; actual cold generation calls also contain a slow lookup rather than trimming it from the average. Deepgram closed the HEAD connections, so its intended warm probes are classified as cold by actual reuse instead of silently reporting a warm average.

The warm instrumented LLM first-text average splits into these directly observed, additive intervals:

| Interval | Mean |
| --- | ---: |
| SDK call to transport invocation | 4.09 ms |
| Transport invocation to locally flushed request | 8.80 ms |
| Locally flushed request to response headers | 503.88 ms |
| Response headers to first nonempty SSE text content | 497.68 ms |
| Raw SSE text arrival to SDK consumer | 0.31 ms |
| Total SDK first text | 1,014.76 ms |

The response-header-to-text interval is not pure inference: it can include provider scheduling, prompt prefill, generation, buffering, and transit of the next streaming packet. A HEAD response from a different endpoint cannot be subtracted from generation TTFT to establish exact inference time. No provider server-side queue/inference timestamps or synchronized one-way network timestamps are available in these trials. The response after first text lasts another **467 ms** on average; that is observed streaming generation plus delivery, not pure model compute.

Fish's cold first-audio path spends **968 ms** reaching its first text-send call, then **949 ms** until a raw audio message arrives, then **4 ms** in decoding/buffering/SDK delivery. The first interval includes websocket establishment, upgrade/authentication, and SDK preparation. On pooled sockets, those intervals are **4 ms**, **963 ms**, and **5 ms** respectively. The send timestamp is entry to `ws.send`, not proof that the server received the text. The remaining wait includes synthesis and network transfer.

Deepgram SDK delivery after the raw EndOfTurn message averages **0.32 ms**. Its 821 ms finalization wait includes streaming transport, provider endpointing, transcript finalization, and delivery. Speech is supplied at 20 ms wall-clock intervals through the actual Flux SDK stream, followed by three seconds of silence. The first 1.7 s of the checked-in Portuguese fixture ends approximately 123 ms into a pause; this is an input-frame boundary metric, not an acoustically exact end-of-speech timestamp. Deepgram additionally buffers frames into 50 ms chunks in the installed plugin.

## Sustained browser conversation

`verify-live-turn.mjs --turns=30` held one 30-turn voice conversation on the isolated smoke stack with real providers. Headless Chromium with software rendering injected the same 1.7 s Portuguese clip each turn, after the previous reply was stored and output had been quiet for 1.2 s. The output boundary is the audio thread: an AudioWorklet after LiveKit's gain node, because avatar rendering stalled the page's main thread for up to 2.2 s and hid whole short replies from main-thread meters.

| Measure | Result |
| --- | --- |
| Clip end to reply output, browser | median 2,332 ms, min 2,051, max 5,647 (30 turns) |
| Agent end of turn | median 501 ms, max 581 |
| LLM first token | median 755 ms, max 857 |
| TTS first byte | median 827 ms, max 3,761 |
| Receiver, 36 samples | 0 packets lost, 0 concealed samples, jitter buffer 40–54 ms, playout 40–47 ms; no decode counter |
| Evidence | 66 messages stored in order: greeting, 35 Student messages, 30 replies; append mean 47 ms, max 356; 0 failed, revoked or unsettled |

LLM first-token time did not grow with the 30-turn history. The slow early turns matched TTS first-byte spikes of 1.7–3.8 s. Speech recognition ended 5 of the 30 Student turns at a short pause, storing the rest as a second Student message; the Agent cancelled its first reply and answered once.

In an earlier 30-turn attempt, the Deepgram socket stopped answering after turn 17; the cause, provider or network, is unknown. The plugin pings every 30 s and waits 15 s for the pong, so a silent stall is detected 15–45 s late. Turn 18 fell inside that window: the Agent logged no end of turn, transcript or reply for it, and the Student got no notice. The SDK started a new connection 100 ms after the ping timed out; the run ended before a later turn could show whether that worked. The session summary's `recoverableProviderErrors` stayed empty, because the SDK logs a speech recognition retry as a warning without emitting an error event.

## Limits and interpretation

- The application path is browser → LiveKit → Agent → DeepSeek, with Agent → Fish → LiveKit → browser for speech. Voice input also travels Agent → Deepgram; session admission and transcript persistence travel Agent → Fastify. These component measurements exercise the provider SDKs and local LiveKit transport in isolated rooms.
- Fastify health timing includes a database health probe. It does not measure authenticated session admission, transcript insertion, dispatch, SSE notification, or browser → Fastify over a remote network.
- The diagnostic LLM/TTS loop waits for all text before synthesizing. Its warm text-to-first-audio mean is 2.460 s. Production streams sentences to TTS and overlaps stages; that number must not be presented as production turn latency. Browser decoding, jitter buffers, physical microphone/speaker latency, and first audible playback require browser/device instrumentation and remain unmeasured here.
- Prompt input is a small clinic persona plus five rotating Portuguese requirements questions, without conversation history or tools. This establishes this workload's cost, not long-history performance. Token usage and resulting audio durations are retained so output length can be accounted for.
- Samples are serial rather than a load test. Small independent-host probe sets are interleaved by cold/warm condition; provider turn cohorts are sequential. The speech/local-hop run overlaps some generation trials. The instrumented process observed a 13.22 ms p99 event-loop interval and 63.93 ms maximum interval with a 10 ms monitor resolution. That is scheduling evidence, not 10 ms overhead added to every SDK event. Full repository verification runs after provider measurement.
- Means, sample standard deviations, medians, p95, minima, maxima, and an explicitly approximate normal mean interval are available in the summary. Short correlated cohorts do not establish a robust confidence interval or production SLO. Failures remain in the artifacts rather than being replaced with successful samples.

The largest measured controllable startup penalty is Fish websocket establishment: approximately 950 ms more to first audio than pooled use. This comparison includes provider variation and initialization, so it is not all TCP/TLS time. No timeout or provider-profile changes follow automatically from these measurements.

## Reproduce

From the repository root with Node 24, standalone pnpm 12.11.2, restored `.env.keys`, running local API/LiveKit, and ffmpeg installed:

```sh
pnpm --filter @rehearsal/agent measure:performance
pnpm --filter @rehearsal/agent measure:hops
pnpm --filter @rehearsal/agent measure:sdk-baseline
pnpm --filter @rehearsal/agent exec node scripts/summarize-live-agent-performance.mjs
```

These commands call paid providers and create isolated temporary LiveKit rooms; they do not write Rehearsal Evidence. The performance loop includes ten 15-second idle waits. Run outside a restricted network sandbox and avoid concurrent load. Capture a new artifact set together rather than mixing different runs. Output artifacts are [pipeline samples](pipeline-samples.json), [hop samples](hops-samples.json), [production SDK baseline](sdk-baseline-samples.json), and [statistical summary](summary.json).

The upstream [LiveKit observability guide](https://docs.livekit.io/testing/observability/data/) defines pipeline TTFT/TTFB and explains their use for approximate conversation latency. The installed JS plugin implementations are the authority for the transport and buffering behavior instrumented here.
