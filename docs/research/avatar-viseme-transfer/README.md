# Avatar viseme transfer

Conversion sources in `apps/api/asset-sources/avatars/` have `mouthOpen` and `mouthSmile`,
but do not have the Oculus viseme targets used by the Rehearsal renderer. Their
head, teeth and eye meshes share triangle ordering and UV vertex correspondence
with the approved `avatar1.glb` donor.

New exports live in `apps/api/public/rehearsal/avatars/<original-name>-visemes.glb`,
imported into the media catalog and served by Fastify under
`/assets/rehearsal/media/:contentHash`. Originals remain the source
of truth for their geometry, skeletons, materials and textures. The generated
copies are the source of the approved Room asset catalog, which offers every
single-character export with its pt-BR name, description and presentation
gender (`REHEARSAL_AVATAR_CATALOG_SEEDS`). `formal-masculino-02` stays out of
the catalog until a character is chosen from its scene.

Each original model is retained once, outside the public trees, for conversion
and neutral comparisons. Fastify owns the public avatar and background files;
the web application does not bundle duplicate copies. Catalog filenames describe
appearance: `informal-masculino-jaqueta-colorida`
and `formal-masculino-terno-azul-barba`.

## Conversion

From the repository root:

```sh
pnpm --filter @rehearsal/api avatars:transfer
pnpm --filter @rehearsal/api avatars:check
```

The converter reads self-contained GLB v2 files and rejects incompatible
triangle or UV ordering, existing visemes, ambiguous shared face meshes, or
weight animations whose accessor widths would need migration. It fits an affine
transform from corresponding neutral head vertices, then applies its linear
part to the donor's relative position deltas. Translation never enters a morph
delta. Each character's teeth and eyes use its head's transform, preserving
their coordinated movement. This accounts for different face proportions and
rest orientations without replacing the character's neutral face.

All fifteen named Oculus targets are appended after the original targets.
Their default weights are zero, and silence has zero displacement. Normal
deltas are calculated from the deformed geometry relative to its neutral
geometry while retaining the authored neutral normals. The original binary
buffer is retained byte for byte, including images, skin weights, inverse bind
matrices, and original mouth targets. Output names, source and output hashes,
alignment matrices, moved vertex counts and maximum displacement are recorded
in [the transfer report](transfer-report.json).

`formal-masculino-02.glb` is a scene with multiple characters. Its new export
preserves the whole scene and transfers the targets separately for each
skeleton. It needs an explicit character-selection decision before becoming a
single-avatar catalog entry.

## Success criteria

| Check | Required result |
| --- | --- |
| Original data | Exact original binary prefix; unchanged skeletons, materials, textures, scenes and original accessor definitions |
| Vertex correspondence | Identical triangle indices and UV coordinates for every transferred mesh |
| Alignment | No reflection; determinant between 0.4 and 2; neutral alignment RMS below 20 mm |
| Viseme content | Complete named set; finite position and normal deltas; nonzero head deformation for every speech target; silence displacement exactly zero |
| Transfer fidelity | Float32 position deltas exactly match the donor deltas transformed by the fitted linear matrix |
| Geometry bounds | Every transferred displacement below 100 mm |
| GLB validity | No Khronos glTF Validator errors and no introduced issues compared with the original file |
| Neutral appearance | Original and transferred renders differ in at most 0.01% of pixels, ignoring channel differences of 3 or less |
| Visible speech | Each non-silence target changes at least 25 pixels in a 480 × 480 face render |
| Interpolation | Weight 0.5 changes at least 5 pixels from both neutral and weight 1 |
| Reset | Weight zero returns to the transferred neutral render with no changed pixels |
| Animation playback | Three.js AnimationMixer applies every speech target, produces visible movement and returns to neutral |
| Body compatibility | Existing Idle and StandingGreeting clips move bones while viseme weights remain active |

The tiny neutral-render tolerance permits GPU arithmetic and rasterization
differences between shaders with different morph counts; neutral geometry and
all original binary data must still match exactly. These checks establish
loadability, visible deformation, interpolation and animation compatibility.
They do not establish phoneme recognition or perceptual naturalness. Visemes
with equal donor deformations remain equal; the transfer does not invent
independent expressions.

The API tests inspect the actual morph accessors and compare the generated
assets with the original and donor data. The official validator's inherited
warnings, such as runtime-generated tangent space and skinned mesh hierarchy
warnings, are kept in [the format report](format-report.json).

## Visual inspection

```sh
pnpm --filter @rehearsal/web avatars:preview
```

Open `http://127.0.0.1:5186`. Select a model, scrub a target's weight, compare
against the original, play the viseme sequence, or play the body greeting.
This is a local inspection tool, independent of login and the product's approved
asset catalog. It serves allowlisted preview code, local Three.js modules,
avatar/animation assets and speech fixtures. Its audio test uses the production
lip-sync and secondary-motion drivers; see [speech animation](../avatar-speech-animation.md)
for Fish fixture generation, controls, rig limitations and browser verification.

For repeatable Chromium WebGL checks and saved evidence:

```sh
pnpm --filter @rehearsal/web avatars:verify
```

The command uses `/usr/bin/chromium` by default. Set
`AVATAR_CHROMIUM_EXECUTABLE` for another local Chromium installation. It checks
every character in every generated GLB using the installed Three.js loader,
skeleton cloning and AnimationMixer, and saves [browser measurements](browser-report.json),
contact sheets and smooth animation recordings:

- [Male viseme sheet](male-viseme-sheet.png) and [animation](male-viseme-animation.webm)
- [Female viseme sheet](female-viseme-sheet.png) and [animation](female-viseme-animation.webm)

Recordings start their clock on the first animation frame, avoiding negative
AnimationMixer time when a busy browser delivers an earlier frame timestamp.
The recording checks that every speech viseme reaches a visible weight and
changes rendered pixels. [Recording measurements](recording-report.json) can
be refreshed independently with:

```sh
pnpm --filter @rehearsal/web avatars:verify --record-only
```

The representative male and female contact sheets show lip closure, jaw opening
and rounded vowels with coordinated teeth motion. They retain the original
neutral faces and show no major clipping in those samples. The interactive
character selector also exposes each face in a multi-character export.

The inspection sequence exercises all targets. Rehearsal's live audio
estimator blends restrained `viseme_aa`, `viseme_E`, `viseme_O`, `viseme_U` and
`viseme_SS` contributions within one deformation budget. These are broad audio
hints; the remaining targets require reliable phoneme timing. Before catalog
approval, inspect lip closure, teeth clipping and speech readability for the
chosen avatar at the actual product camera and lighting.

## References

- [Khronos morph targets](https://github.com/KhronosGroup/glTF-Tutorials/blob/main/gltfTutorial/gltfTutorial_018_MorphTargets.md): glTF stores relative attribute deltas.
- [Khronos glTF Validator](https://github.com/KhronosGroup/glTF-Validator/tree/main/node): validates GLB structure and binary data.
- [Three.js GLTFLoader](https://threejs.org/docs/pages/GLTFLoader.html): loads the generated files using the renderer's installed library.
