# Rehearsal Web

The web application is the browser client for Rehearsal: a client-only single-page app built with Vite and TanStack Router. Fastify owns authentication, authorization, domain behavior, AI orchestration, and SQLite persistence.

Vite bundles Geist, Playfair Display, Roboto Slab and Source Code Pro from Fontsource. Keep font requests on the app origin so they work under the production content security policy.

The browser always calls its own origin. Fastify serves the built SPA beside `/api`; under `pnpm dev`, Vite serves it on port 5173 and proxies `/api` and `/assets` to the API on 3001, whose `apps/api/.env` sets `PUBLIC_URL` to the Vite origin.

## Structure

- `src/routes/` holds file-based routes. The root route looks up the session once per navigation and puts `actor` and `locale` in route context; loaders only read, so preloading never starts or creates a Rehearsal.
- The Rehearsal route renders the workspace; `useRehearsalWorkspaceRuntime` owns its store synchronization, assets, boot, and Start request. The workspace is keyed by Rehearsal id so navigation resets local intent, while snapshot invalidations preserve live messages. Initial transcript hydration and interaction permissions are published atomically. Start waits for scene readiness and refreshes the server snapshot even if its response is lost. The Activity workspace merges the Responses of each refreshed snapshot, so feedback an Instructor records while the page is open appears without a reload.
- `src/lib/api-client.ts` is the only module that calls `fetch`. It parses every answer with the shared contract and returns a result value: an HTTP failure (with the API's coded body when present), a network failure, or a response that broke the contract. It never retries a mutation.
- `src/api/` holds one module per API domain; see [its README](src/api/README.md).
- Chunks build into `dist/static/`, because Fastify serves its own media under `/assets/`.

## Presentation ownership

Instructor drafts preserve Activity and option identities through editing and reordering. Student Activity payloads omit the grading rule. Drafts stay in the current tab until the Student confirms Finalize. The dashboard can count submitted answers only. Rehearsal identifiers separate drafts, and read-only views use server Evidence.

`src/localization/` owns typed page dictionaries for `en` and `pt-BR`. The authenticated user's locale selects UI text, document language and `Intl` formatting; it does not alter route URLs or the Stakeholder's speech locale. Translation tokens identify role, page, element/state and intent, such as `studentDashboardPageTitle`. See [TanStack's i18n boundary](https://tanstack.com/router/latest/docs/guide/internationalization-i18n).

Under `src/components/`, `ui/` wraps native elements and Base UI with the app's tokens, sizes and focus styles, `shared/` holds patterns built from them, and feature folders own state, copy and side effects. Actions use `Button`'s CVA variants; router links keep anchor semantics through `buttonVariants`.

Wrap each form control in `Field`:

```tsx
<Field label="Nome da sala" description="Visível para os estudantes." error={error}>
  <Input value={name} onValueChange={setName} required />
</Field>
```

[Base UI Field](https://base-ui.com/react/components/field) labels the control and lists, in its `aria-describedby`, the control's own ids, then the description, then the error. A non-empty `error` marks the control invalid until the caller clears it. `help` adds a popover beside the label, `hideLabel` keeps the label for assistive technology only, and `disabled` disables the control. `Input`, `Textarea` and `NativeSelect` report `onValueChange(value)`; `NativeSelect` takes plain `<option>` children.

A single choice among cards is a `ChoiceGroup` of `ChoiceCard` radios with arrow-key movement. Cards style their selected state with `data-checked:` and show `ChoiceCheck`. Room lists page with `Pagination`, empty lists show `EmptyState`, and pending work shows `Spinner`, which respects reduced motion. Put one status or alert role on the message itself. Room actions, draft exit and Finalize confirm with `ConfirmDialog`, whose body is a form, so a field inside it confirms on Enter. Browser unload protection stays native. The Rehearsal route controls Base UI Tabs; the Room wizard is an ordered list of steps, because the authoring model decides which are reachable.

Mobile navigation uses the local `Sheet` wrapper over [Base UI Drawer](https://base-ui.com/react/components/drawer). Drawer owns focus trapping, gesture handling and scroll arbitration; the wrapper exposes Content/Full detents and an accessible handle. [Silk](https://silkhq.com/docs/sheet) is an interaction reference, not a runtime dependency.

The Rehearsal workspace keeps the live session out of the render path:

- `RehearsalWorkspaceLayout` is one CSS grid (`.rehearsal-workspace` in `styles.css`) whose transcript, stage and Activities never move in the React tree; `data-view` only assigns grid areas. The Activities pane sits in React `<Activity>`, so it is pre-rendered while hidden and keeps drafts, scroll and focus; the stage is never inside `<Activity>`, which would tear down its WebGL context.
- A view switch is page state (`useRehearsalWorkspaceView`), not a navigation: TanStack's history wraps `history.replaceState`, so even a URL rewrite would rerun the root `beforeLoad` session fetch.
- The route owns the Activity workspace but never subscribes to it. Components read narrow selections (`useRehearsalActivityWorkspaceSelection`, `useRehearsalActivityWorkspaceEntry`), and the controller keeps unchanged entries and id lists identical across publishes, so a keystroke re-renders one card.
- The avatar canvas resizes debounced, after a switch or splitter drag has painted; the splitter writes a CSS variable inside an animation frame and renders nothing in React.

`src/devtools/render-probe.tsx` wraps the workspace's subtrees in React `<Profiler>` during development and exposes commit counts, durations and live-connection transitions on `window.__rehearsalRenderProbe` (`summary()`, `reset()`). Production builds render the children directly.

## Environment

Declared in `Dotenv.toml` and checked by `pnpm env:check`.

- `VITE_DEBUG_AI_MODE` enables the browser-side AI debug experience in development builds.

## Microphone and rendering

`pnpm test` runs two Vitest projects. `node` covers logic through injected fakes in `*.test.ts`. `browser` renders shared components in headless Chromium through [Vitest Browser Mode](https://vitest.dev/guide/browser/) and `vitest-browser-react`, so accessible names, descriptions, focus and keyboard behavior come from a real browser. Name those files `*.browser.test.tsx`. Follow [Vitest component testing](https://vitest.dev/guide/browser/component-testing): `await render(...)`, query the returned screen by role or label, act through locator methods such as `fill` and `click`, and assert with `expect.element`, which retries. `src/test/browser-setup.ts` registers automatic cleanup. Install the pinned browser once per machine:

```bash
pnpm exec playwright install chromium
```

Run one project with `pnpm exec vitest run --project browser`. The browser project loads no stylesheet by default, so Base UI's unstyled inert layer covers dialog popups there: drive dialogs with focus and the keyboard. A test that checks what CSS shows or hides imports `@/styles.css` and sets its viewport.

### Local microphone feedback

A voice Room waits for a live, unmuted preview track. Permission denial, a busy or lost device and hardware mute keep Start disabled. Retry reopens the selected input. Quiet audio never blocks Start. Text-only Rooms skip capture. During connection, microphone publication and mute changes run in sequence and follow the latest Student choice.

Each preview request calls `getUserMedia` once. Success, failure, a device change and an ended track all list the inputs the browser permits, so a busy device (`NotReadableError`) still leaves other inputs without a second capture. The browser default is always offered, the selector shows the Student's request, and a note names the input a default request actually opened. A stream, failure or listing that completes after release is discarded, only the newest listing applies, and a failed listing keeps the previous one.

The setup panel owns a temporary capture until release. The live dock borrows LiveKit’s microphone publication and follows track restarts. Both meters use a 512-sample RMS window on the shared playback context, a −60 dBFS floor, immediate attack, and a 45 ms release. The history stops moving at silence. Reduced motion switches to a level bar. Neither analyser connects input to speakers. Only the runtime and SDK stop published tracks.

In a live conversation the voice dock announces a system mute when the published track is live and muted by the browser. Below `lg` the stage has no room for the message, so a banner under the header shows it instead. The alert clears on recovery or explicit Student mute. Ordinary silence leaves the alert hidden. The browser test simulates native events on a silent Web Audio track, at phone and desktop width with the app's styles. Physical input switching, permission revocation and visible meter latency still require device checks.

The meter harness and its measurements are in [microphone feedback](../../docs/research/microphone-feedback.md).

The inline audio error button in Conversa and Atividades invokes the same workspace retry command as the boot overlay. Below `lg` it sits in the banner under the header. It replaces the failed live attempt without navigating away or discarding local Activity edits. After microphone denial, restore permission before retrying.

### Practice rendering

The practice scene samples its own visible frame times and gives up quality one step at a time. A step down needs at least 12 of 16 frames over 40 ms.

1. Full: the display's pixel ratio, capped at 1.5.
2. Reduced: pixel ratio 0.65.
3. Paced: also at most about 10 draws per second. Animation, speech and frame sampling still run on every display frame, and a resize always draws.

240 consecutive frames below 22 ms restore one step, and each recovery doubles that wait up to 3,840 frames, so a device that is fast only at the cheaper step settles there. Hidden intervals and pauses over a second reset the sample. Pacing trades smooth motion for a responsive page on slow devices; [the measurements](../../docs/research/avatar-slow-rendering.md) show why resolution alone is not enough, and a measurable gain under software rendering. Expect an improvement on other slow devices, not a guaranteed frame rate or reply time. Instructor preview framing, the microphone canvas and transcript resolution are independent.
