# Voice activity detection

How the Agent's bundled Silero detector responds to degraded microphone input. Deepgram Flux supplies turn boundaries; Silero supplies speech activity for interruption handling.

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

Compare these measurements with Agent and browser diagnostics before changing either stage. Detector timestamps alone cannot establish syllable clipping, final transcript accuracy or playback latency.
