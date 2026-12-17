# Rehearsal Web

The web application is the browser client for Rehearsal: a client-only single-page app built with Vite and TanStack Router. Fastify owns authentication, authorization, domain behavior, AI orchestration, and SQLite persistence. The development database lives under `apps/api/data/` by default.

The browser always calls its own origin. In a deployment Fastify serves the built SPA alongside `/api`; under `pnpm dev`, Vite serves it and proxies `/api` and `/assets` to the API at `http://localhost:3001`.

## Structure

- `src/routes/` holds file-based routes. The root route looks up the session once per navigation and puts `actor` and `locale` in route context; loaders only read, so preloading never starts or creates a Rehearsal.
- The Rehearsal route renders the workspace; `useRehearsalWorkspaceRuntime` owns its store synchronization, assets, boot, and Start request. The workspace is keyed by Rehearsal id so navigation resets local intent, while snapshot invalidations preserve live messages. Initial transcript hydration and interaction permissions are published atomically. Start waits for scene readiness and refreshes the server snapshot even if its response is lost. The Activity workspace merges the Responses of each refreshed snapshot, so feedback an Instructor records while the page is open appears without a reload.
- `src/lib/api-client.ts` is the only module that calls `fetch`. It parses every answer with the shared contract and returns a result value: an HTTP failure (with the API's coded body when present), a network failure, or a response that broke the contract. It never retries a mutation.
- `src/api/` holds one module per API domain; see [its README](src/api/README.md).
- Chunks build into `dist/static/`, because Fastify serves its own media under `/assets/`.

## Presentation ownership

Instructor drafts preserve Activity and option identities through editing and reordering. Student Activity payloads omit the grading rule. Drafts stay in the current tab until the Student confirms Finalize. The dashboard can count submitted answers only. Rehearsal identifiers separate drafts, and read-only views use server Evidence.

`src/localization/` owns typed page dictionaries for `en` and `pt-BR`. The authenticated user's locale selects UI text, document language and `Intl` formatting; it does not alter route URLs or the Stakeholder's speech locale. Translation tokens identify role, page, element/state and intent, such as `studentDashboardPageTitle`. See [TanStack's i18n boundary](https://tanstack.com/router/latest/docs/guide/internationalization-i18n).

Form fields compose [Base UI Field](https://base-ui.com/react/components/field) parts from `components/ui/field.tsx`: `Field`, `FieldLabel`, `FieldDescription` and `FieldError`. `Input`, `Textarea` and `NativeSelect` all render through Base UI's field control, so inside a `Field` they get a generated id, a label, and an `aria-describedby` that lists caller ids first, then the visible description and error. `components/shared/text-field.tsx` adds `TextField` and `TextareaField`, with `label`, `description` and `error` props in the style of Mantine. The caller decides validity: a non-empty `error` marks the control invalid until the caller clears it. Compose the parts directly for adornments or help beside the label. Use `NativeSelect` for short plain option lists. See the [component plan](../../docs/web-components.md).

Mobile navigation uses the local `Sheet` wrapper over [Base UI Drawer](https://base-ui.com/react/components/drawer). Drawer owns focus trapping, gesture handling and scroll arbitration; the wrapper exposes Content/Full detents and an accessible handle. [Silk](https://silkhq.com/docs/sheet) is an interaction reference, not a runtime dependency.

The Rehearsal workspace keeps the live session out of the render path:

- `RehearsalWorkspaceLayout` is one CSS grid (`.rehearsal-workspace` in `styles.css`) whose transcript, stage and Activities never move in the React tree; `data-view` only assigns grid areas. The Activities pane sits in React `<Activity>`, so it is pre-rendered while hidden and keeps drafts, scroll and focus; the stage is never inside `<Activity>`, which would tear down its WebGL context.
- A view switch is page state (`useRehearsalWorkspaceView`), not a navigation: TanStack's history wraps `history.replaceState`, so even a URL rewrite would rerun the root `beforeLoad` session fetch.
- The route owns the Activity workspace but never subscribes to it. Components read narrow selections (`useRehearsalActivityWorkspaceSelection`, `useRehearsalActivityWorkspaceEntry`), and the controller keeps unchanged entries and id lists identical across publishes, so a keystroke re-renders one card.
- The avatar canvas resizes debounced, after a switch or splitter drag has painted; the splitter writes a CSS variable inside an animation frame and renders nothing in React.

`src/devtools/render-probe.tsx` wraps the workspace's subtrees in React `<Profiler>` during development and exposes commit counts, durations and live-connection transitions on `window.__rehearsalRenderProbe` (`summary()`, `reset()`). Production builds render the children directly.

## Development

Use Node 24 and standalone pnpm 12.11.2. The `.env` files are committed; restore the gitignored root `.env.keys` for credential decryption. From the repository root:

```bash
pnpm install
pnpm dev
```

The web app is available at `http://localhost:5173`, with the API at
`http://localhost:3001`. For the API to accept sign-in from the Vite origin,
`apps/api/.env` sets `PUBLIC_URL=http://localhost:5173`.

## Environment

Declared in `Dotenv.toml` and checked by `pnpm env:check`.

- `VITE_DEBUG_AI_MODE` enables the browser-side AI debug experience in development builds.

## Checks

Run these from `apps/web`, or use `pnpm --filter @rehearsal/web <script>` at the root. `pnpm verify` is the full repository gate.

```bash
pnpm test
pnpm lint
pnpm check-types
pnpm format:check
pnpm build
```

`pnpm test` runs two Vitest projects. `node` covers logic through injected fakes in `*.test.ts`. `browser` renders shared components in headless Chromium through [Vitest Browser Mode](https://vitest.dev/guide/browser/) and `vitest-browser-react`, so accessible names, descriptions, focus and keyboard behavior come from a real browser. Name those files `*.browser.test.tsx`. Follow [Vitest component testing](https://vitest.dev/guide/browser/component-testing): `await render(...)`, query the returned screen by role or label, act through locator methods such as `fill` and `click`, and assert with `expect.element`, which retries. `src/test/browser-setup.ts` registers automatic cleanup. Install the pinned browser once per machine:

```bash
pnpm exec playwright install chromium
```

Run one project with `pnpm exec vitest run --project browser`.

### Local microphone feedback

A voice Room waits for a live, unmuted preview track. Permission denial, a busy or lost device and hardware mute keep Start disabled. Retry reopens the selected input. Quiet audio never blocks Start. Text-only Rooms skip capture. During connection, microphone publication and mute changes run in sequence and follow the latest Student choice.

Each preview request calls `getUserMedia` once. Success, failure, a device change and an ended track all list the inputs the browser permits, so a busy device (`NotReadableError`) still leaves other inputs without a second capture. The browser default is always offered, the selector shows the Student's request, and a note names the input a default request actually opened. A stream, failure or listing that completes after release is discarded, only the newest listing applies, and a failed listing keeps the previous one.

The setup panel owns a temporary capture until release. The live dock borrows LiveKit’s microphone publication and follows track restarts. Both meters use a 512-sample RMS window on the shared playback context, a −60 dBFS floor, immediate attack, and a 45 ms release. The history stops moving at silence. Reduced motion switches to a level bar. Neither analyser connects input to speakers. Only the runtime and SDK stop published tracks.

Run `pnpm --dir apps/web exec vite --port 5189 --strictPort`, then `pnpm exec node apps/web/scripts/verify-microphone.mjs` with Playwright available (or PLAYWRIGHT_PATH pointing to its installation and CHROMIUM_PATH to the browser). The harness profiles the setup and dock in Chromium at desktop and mobile width with 4× mobile CPU throttling. It substitutes a Web Audio source with alternating amplitudes and pauses, holds speech activity off, and saves DevTools traces in /tmp. Use the same scripts against the original source for comparison.

| Desktop / throttled mobile | Original | Published track |
| --- | --- | --- |
| Extra capture calls | 1 / 1 | 0 / 0 |
| Setup React commits per second | 60 / 45 | 0 / 0 |
| Canvas bounds reads | 392 / 399 | 0 / 0 |
| Draws per second | 30 / 30 | 59.8 / 59.6 |
| Mean draw callback ms | 1.16 / 2.13 | 0.30 / 1.68 |
| Detected pulses out of 20 | 0 / 0 | 20 / 20 |
| Signal change to newest bar p95 ms | no response | 31.9 / 35.8 |
| Mute to canvas clear ms | no active signal | 10.6 / 69 |

These are development component measurements. Callback time includes instrumentation. The original probe checked all bars and detected no pulse. The new probe checks just the newest bar to exclude residual history. Neither measures scanout, physical devices, WebGL load or a full conversation.

The inline audio error button in Conversa and Atividades invokes the same workspace retry command as the boot overlay. It replaces the failed live attempt without navigating away or discarding local Activity edits. After microphone denial, restore permission before retrying.

### Practice rendering

The practice canvas follows its own visible frame times. When at least 12 of 16 frames exceed 40 ms, it reduces WebGL pixel ratio to 0.65. It restores normal resolution after 240 consecutive frames below 22 ms. Hidden intervals and pauses over a second reset the sample. The policy trades detail for rendering time on slow devices. Instructor preview framing, the microphone canvas and transcript resolution are independent.
