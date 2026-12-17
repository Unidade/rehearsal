# Microphone feedback

Why the setup panel and live dock meter the published LiveKit track instead of opening a second capture. Behaviour is described in [the web README](../../apps/web/README.md#local-microphone-feedback).

## Harness

From the repository root, run `pnpm --dir apps/web exec vite --port 5189 --strictPort`, then `pnpm exec node apps/web/scripts/verify-microphone.mjs` with Playwright available (or `PLAYWRIGHT_PATH` pointing to its installation and `CHROMIUM_PATH` to the browser). The harness profiles the setup and dock in Chromium at desktop and mobile width with 4× mobile CPU throttling. It substitutes a Web Audio source with alternating amplitudes and pauses, holds speech activity off, and saves DevTools traces in `/tmp`. To evaluate a meter change, run the harness before and after it.

## Results

| Desktop / throttled mobile | Separate capture meter | Published-track meter |
| --- | --- | --- |
| Extra capture calls | 1 / 1 | 0 / 0 |
| Setup React commits per second | 60 / 45 | 0 / 0 |
| Canvas bounds reads | 392 / 399 | 0 / 0 |
| Draws per second | 30 / 30 | 59.8 / 59.6 |
| Mean draw callback ms | 1.16 / 2.13 | 0.30 / 1.68 |
| Detected pulses out of 20 | 0 / 0 | 20 / 20 |
| Signal change to newest bar p95 ms | no response | 31.9 / 35.8 |
| Mute to canvas clear ms | no active signal | 10.6 / 69 |

These are development component measurements. Callback time includes instrumentation. The separate-capture probe checked all bars and detected no pulse; the published-track probe checks just the newest bar to exclude residual history. Neither measures scanout, physical devices, WebGL load or a full conversation.
