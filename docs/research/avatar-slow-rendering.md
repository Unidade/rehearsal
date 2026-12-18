# Avatar rendering on slow devices

Why the practice scene limits how often it draws, and not only its resolution, when a renderer cannot keep up. Behaviour is described in [the web README](../../apps/web/README.md#practice-rendering).

## Method

The production build ran in a visible Google Chrome window at 1280×720, in a live voice Rehearsal with an 848×664 stage. A stand-in LiveKit participant of kind `AGENT` published the committed Portuguese speech fixture in a loop, so the dock, waveform, WebRTC playback and lip sync were active without a provider. The same scene ran on a Radeon Vega 8 and with `--disable-gpu --enable-unsafe-swiftshader` on the same 8-thread computer.

three.js announces its renderer and scenes on `window.__THREE_DEVTOOLS__`. Defining that `EventTarget` before the page loads exposes the application's own renderer without changing the application. Each measurement covers 3.5 s. Timer delay is the lateness of a repeating 20 ms timeout and stands for how long other main-thread work waits.

## Cause

The scene is 10 draw calls and 16,475 triangles with 4× MSAA. On the GPU a draw takes 1.6 ms at pixel ratio 1. Under software rendering, one change at a time (both passes where they differ):

| Software rendering | Draws per second | Timer delay p50 / p95 ms | Time in long tasks |
| --- | ---: | ---: | ---: |
| Pixel ratio 1 | 10 | 167–169 / 193–251 | 96–99% |
| Pixel ratio 0.65 | 17 | 93–94 / 101–116 | 98–100% |
| 0.65 without CSS backdrop blur | 15–18 | 89–94 / 106–195 | 96–98% |
| 0.65, 10 draws per second | 10 | 0.2 / 43 | 35–41% |
| 1, 10 draws per second | 10 | 80–89 / 172–205 | 89–95% |
| Scene not drawn | 0 | 0.2 / 1 | 0% |

At pixel ratio 0.65 the main thread spent 2,012 of 2,157 traced busy milliseconds in `CommandBufferProxyImpl::WaitForGetOffset`, waiting for the GPU process to consume earlier draws. An unlimited scene turns cheaper frames into more frames, so the queue stays full. Neither change is enough alone: at pixel ratio 1 a draw costs about as much as the pacing interval.

Creating the context without MSAA lowered the frame time from 57 to 40 ms, but an existing context cannot change it, so switching would reload the scene.

## Result

Two sessions per build, in alternating order, with the policy choosing its own step:

| | Software, resolution only | Software, with pacing | GPU, both builds |
| --- | ---: | ---: | ---: |
| Draws per second | 17.4 / 16.6 | 10 / 10 | 60 |
| Timer delay p50 ms | 91 / 94 | 0.2 / 0.2 | 0.2 |
| Timer delay p95 ms | 104 / 114 | 56 / 48 | 3 |
| Time in long tasks | 100% / 98% | 46% / 46% | 0% |
| GPU process CPU cores | 6.4 / 6.3 | 3.5 / 3.5 | 0.4 |
| Input to next paint p50 ms | 176 / 184 | 80 / 64 | 56 / 40 |
| Input to next paint max ms | 208 / 296 | 104 / 128 | 208 |

Inputs were eight microphone toggles and four view switches per session. The canvas redrew within 14 ms of each resize. The GPU column is one session per build; both stayed at full quality.

## Live conversation

One session used the built images, live speech and language providers, and a visible Chrome window with software rendering. The same 1.7 s Portuguese clip was spoken 29 times in 290 s.

| | Result |
| --- | ---: |
| Draws per second, median turn (range) | 10 (8.2–10) |
| Timer delay p50 / p95 ms, median turn | 0.2 / 56 |
| Animation-loop intervals over 25 ms | 2,898 of 11,833 |
| Audio packets lost / samples concealed | 0 / 0 |
| Clip end to reply output ms, median / p95 / max | 2,765 / 5,616 / 8,555 |
| Transcript writes stored / failed | 68 / 0 |

Each clip has exactly one stored reply, in order. Speech recognition stored nine clips as two Student messages, and those took a median of 3,863 ms against 2,602 ms for the other twenty. In the slowest turn the transcript arrived about 6 s after the clip ended, while timer delay matched the fast turns.

This session shows that a paced scene stays responsive through a sustained conversation. It does not show a faster reply: speech recognition, the language model and speech synthesis account for most of that interval, and no session of the previous build ran under the same conditions.

The gain is measurable on the tested computer: less main-thread delay, shorter input response and less CPU use. Other slow devices are expected to improve for the same reason, but that is an expectation, not a guarantee. A phone, a low-end GPU and speaker output remain unmeasured. SwiftShader stands in for a device without usable graphics acceleration.
