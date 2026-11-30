# Avatar speech and secondary animation

Rehearsal uses a causal browser audio driver for plausible stylized speech,
with small independent head and eye movements. The goal is readable speech
and a calm face, rather than phoneme-perfect performance capture.

The production renderer and the local avatar preview import the same
`apps/web/src/lib/lipsync.ts` and `avatar-presence.ts` implementations. The
preview server strips TypeScript from those allowlisted modules using Node;
it does not contain a separate lip-sync algorithm. Each scene reads its own
lipsync driver: the Student practice scene reads the Rehearsal's, and the
Instructor's authoring preview creates one for its voice samples.

## Animation principles applied

Disney describes timing, anticipation, follow-through, and secondary action
as tools for making a character feel alive. Microsoft's animation guidance
also describes easing into and out of a movement. Here these principles mean:

- **Timing:** animation follows the audio being played, rather than the text
  generation clock. There is no audio queue, remote recognition call, or
  intentional lookahead added by the animation driver.
- **Easing:** a speech envelope opens quickly and closes more slowly. The
  interpolation coefficient is `1 - exp(-dt / tau)`, so its timing does not
  depend on the render frame rate.
- **Overlap:** mouth families crossfade while their total strength stays
  bounded. This approximates visual continuity; it is not phonetic
  coarticulation inference.
- **Follow-through:** at a pause or interruption, preserve the last mouth
  proportions while their amplitude decays. Switching to an arbitrary vowel
  before closing would introduce another visible expression.
- **Secondary action:** occasional paired gaze shifts, small head drift,
  and a small speech-onset nod keep the character present. They do not pulse
  with every audio sample. Eyebrow emphasis, where available, accompanies the
  onset gesture rather than volume spikes.
- **Restraint:** limit deformation before increasing detail. Combining several
  full-strength mouth poses distorts stylized faces.

True anticipation would require a future speech signal. This implementation
intentionally starts from current playback samples; it cannot anticipate
unreceived audio without buffering it. The selected constants are engineering
starting points, not values prescribed by the cited animation literature.

## Lip-sync computation

The WebAudio adapter sets FFT smoothing to zero and precomputes a map from
frequency bins to a fixed 256-entry spectrum over 100–8000 Hz. It converts the
logarithmic byte spectrum back to linear amplitude through a lookup table.
PCM RMS from the same analyser supplies an independent loudness/silence signal.
A 1024-sample analyser at 48 kHz observes approximately 21 ms of signal; that
analysis window and render scheduling still contribute visual response time.
Removing FFT smoothing avoids stacking another long decay on the animation.

The speech gate opens above RMS 0.008 and stays open above 0.004. This hysteresis
rejects low-level noise without adding a hold timer to every pause. Above the
noise floor, compressed loudness drives a bounded envelope; loud or clipped
speech cannot force a full-strength expression.

| Control | Setting | Purpose |
| --- | --- | --- |
| Envelope attack | 35 ms time constant | Visible first-frame onset with an eased opening |
| Envelope release | 85 ms time constant | Gentle closure after silence or interruption |
| Articulation crossfade | 65 ms time constant | Suppress spectral flicker without a shape-selection timer |
| Combined morph budget | 0.68 maximum | Keep simultaneous deformations restrained |
| Default expression strength | 0.85 | Default maximum combined weight is 0.578 |
| Exact rest | Envelope below 0.0001 becomes zero | Eliminate persistent residual mouth movement |

Time constants describe exponential response, not the duration until an
animation is fully open or closed. Most visible release happens over roughly
250–450 ms, depending on the starting pose and render cadence. Existing silence
at the end of a recording can let the mouth settle before its `ended` event.

Low, mid, and high spectral bands create soft scores for `aa`, `E`, `O`, `U`,
and `SS`. Normalize those scores, crossfade their proportions, then multiply
by the single envelope and budget. The renderer applies these weights directly;
it does not add another frame-based mouth lerp. Teeth and head use matching
viseme weights. No additional smile or mouthOpen target is layered on top.

RMS thresholds assume speech at a reasonable playback level. Very quiet speech
can be underanimated; synthetic background noise above the gate can animate the
mouth. Spectral bands are broad visual hints and cannot establish vowel identity.

## The fifteen available visemes

The model names follow the Oculus/RPM set. This vocabulary is useful for
inspection and future timed phoneme input, but the current audio estimator
cannot identify each consonant reliably. Meta's reference associates these
visemes with phoneme families:

| Target | Visual/phonetic family | Current driver |
| --- | --- | --- |
| sil | Rest | All speech weights zero; no added sil deformation |
| PP | p, b, m; lip closure | Reserved for reliable timing input |
| FF | f, v; lip-to-teeth contact | Reserved |
| TH | English th | Reserved |
| DD | t, d | Reserved |
| kk | k, g | Reserved |
| CH | ch/j/sh family | Reserved |
| SS | s, z; narrow noisy articulation | Soft high-band contribution |
| nn | n, l | Reserved |
| RR | r family | Reserved |
| aa | Open vowel | Soft opening contribution |
| E | Front vowel | Soft mid-band contribution |
| I | Narrow front vowel | Reserved |
| O | Rounded vowel | Soft low-band contribution |
| U | Tighter rounded vowel | Small low-band contribution |

The donor head contains distinct position deltas for the speech targets.
Several teeth targets share their neutral deformation, and most eye targets
also share neutral geometry. Equal targets on those meshes do not imply that
the head expressions are equal.

The next useful accuracy improvement would be **brief, correctly timed lip
closures**, if the TTS transport supplies reliable phoneme/viseme timestamps.
Use the audio playback clock, retain bounded overlaps, and keep this causal
estimator when timing data is unavailable. Do not infer phoneme timing by
spreading transcript characters across a turn: it drifts during pauses and
changes in speaking speed. More viseme changes per second are not inherently
more natural. Context-dependent viseme research supports considering adjacent
articulations rather than animating isolated poses.

## Ready Player Me rig support

The checked-in catalog and representative transferred models contain `Head`,
`LeftEye`, and `RightEye` bones. Their morph lists contain mouth/viseme controls,
but lack `eyeBlinkLeft`, `eyeBlinkRight`, `eyesClosed`, and eyebrow targets.

`createAvatarPresenceAnimator` inspects the actual rig once and reports its
capabilities. Current files receive paired eye-bone gaze shifts and small local
head rotations. Most time is spent looking forward; excursions last roughly
350–700 ms, separated by several seconds. Head motion stays around a degree,
with a small onset nod. These motions are decorative presence, not a claim
about the Stakeholder's emotion or conversational intent.

Where exported controls exist, paired blinks close in 60 ms and reopen in
120 ms, spaced 3–6 seconds apart. If ARKit blink targets are absent but RPM's
`eyesClosed` target exists, use that instead. Eyebrow emphasis is limited to
0.12 on `browInnerUp` and 0.06 on each `browOuterUp` target. Missing controls
are skipped; rotating or shrinking eyeballs cannot substitute for eyelid
geometry. Do not repurpose lip visemes to fake eyebrows.

Additive bone offsets are restored **before** AnimationMixer evaluates its
next frame, then reapplied after the body pose. This preserves the authored
greeting/idle animation and prevents accumulated rotations. Both implementations
reuse bindings, quaternions, Euler angles, and buffers rather than traversing
the rig or allocating animation objects each frame.

Actual blink and eyebrow motion on the current avatars requires compatible
exports or a validated source of those morph deltas. RPM's developer workshop
explains selecting the ARKit morph group.
The preview exposes a presence toggle and displays supported/missing controls.

## Preview and repeatable evidence

```sh
pnpm --filter @rehearsal/web avatars:preview
# http://127.0.0.1:5186
```

Select an avatar and **Play audio test**. The committed Portuguese Fish sample
covers questions, pauses, and a final closing phrase. Use **Interrupt**, the
native audio controls, or another local sample; uploading a file uses a browser
object URL and does not send it to a provider. The expression slider affects
mouth deformation only. Toggle head/eye motion to compare the same speech.

Generate the Fish fixture again using the API-owned Portuguese voice profile:

```sh
pnpm --filter @rehearsal/api avatars:audio
```

The script runs through dotenvx, calls Fish through the same gateway as the
authoring voice preview, and writes only
the MP3 and public profile/text metadata into `apps/web/scripts/fixtures`.
Neither the preview nor its browser receives a provider credential.
Generating a fixture downloads the complete clip for reproducible inspection;
this does not describe or modify the production streaming path.

```sh
pnpm --filter @rehearsal/web avatars:verify --speech-only
```

Chromium checks visible head and gaze motion, restoration of neutral pose,
real Fish playback, interruption, mouth bounds, and release. It saves an
audio/video recording and screenshot for each renamed avatar, with measurements
in [speech-report.json](avatar-viseme-transfer/speech-report.json). The driver
CPU measurements include audio analysis, morph updates, and secondary animation,
but exclude WebGL rendering. The browser uses software WebGL; these timings
are local evidence, not a mobile device performance guarantee. Reported p95
uses a bounded sample buffer. Hardware/device checks and subjective judgments
of naturalness remain useful alongside these mechanical checks.

- [Jacket avatar recording](avatar-viseme-transfer/informal-masculino-jaqueta-colorida-speech.webm)
- [Suit avatar recording](avatar-viseme-transfer/formal-masculino-terno-azul-barba-speech.webm)

## Sources

- [Disney Animation: animation](https://www.disneyanimation.com/process/animation/): timing, anticipation, follow-through, and secondary action.
- [Microsoft: animation principles](https://learn.microsoft.com/en-us/windows/win32/lwef/animation-principles): easing and movement continuity.
- [Meta: viseme reference](https://developers.meta.com/vr/documentation/unreal/audio-ovrlipsync-viseme-reference/): the fifteen viseme/phoneme families.
- [Context-dependent viseme research](https://arxiv.org/abs/2507.20568): phonetic context and coarticulation weighting.
- [Ready Player Me developer workshop](https://readyplayerme.github.io/rpm-developer-workshops/2023/07/10/rpm-unity-sdk-workshop/): configurable morph groups including ARKit and Oculus visemes.
- [Fish Audio: text to speech](https://docs.fish.audio/api-reference/endpoint/openapi-v1/text-to-speech): authenticated speech generation, format and latency parameters.
