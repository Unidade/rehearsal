# Rehearsal Web

The web application is the browser client for Rehearsal: a client-only single-page app built with Vite and TanStack Router. Fastify owns authentication, authorization, domain behavior, AI orchestration, and persistence; this app renders what it decides. There is no server code here.

The browser always calls its own origin. In a deployment Fastify serves the built SPA alongside `/api`; under `pnpm dev`, Vite serves it and proxies `/api` and `/assets` to the API at `http://localhost:3001`.

## Structure

- `src/routes/` holds file-based routes. The root route looks up the session once per navigation and puts `actor` and `locale` in route context; loaders only read, so preloading never starts or creates a Rehearsal.
- The Rehearsal route renders the workspace; `useRehearsalWorkspaceRuntime` owns its store synchronization, assets, boot, and Start request. The workspace is keyed by Rehearsal id so navigation resets local intent, while snapshot invalidations preserve live messages. Initial transcript hydration and interaction permissions are published atomically. Start waits for scene readiness and refreshes the server snapshot even if its response is lost. The Activity workspace merges the Responses of each refreshed snapshot, so feedback an Instructor records while the page is open appears without a reload.
- `src/lib/api-client.ts` is the only module that calls `fetch`. It parses every answer with the shared contract and returns a result value: an HTTP failure (with the API's coded body when present), a network failure, or a response that broke the contract. It never retries a mutation.
- `src/api/` holds one module per API domain; see [its README](src/api/README.md).
- Chunks build into `dist/static/`, because Fastify serves its own media under `/assets/`.

## Presentation ownership

Instructor drafts preserve Activity and option identities through editing and reordering. Student Activity payloads omit the grading rule; saves and reviews use the persisted response revision. The browser keeps unsaved work separate from server Evidence and never retries a mutation implicitly.

`src/localization/` owns typed page dictionaries for `en` and `pt-BR`. The authenticated user's locale selects UI text, document language and `Intl` formatting; it does not alter route URLs or the Stakeholder's speech locale. Translation tokens identify role, page, element/state and intent, such as `studentDashboardPageTitle`. See [TanStack's i18n boundary](https://tanstack.com/router/latest/docs/guide/internationalization-i18n).

Mobile navigation and Activities use the local `Sheet` wrapper over [Base UI Drawer](https://base-ui.com/react/components/drawer). Drawer owns focus trapping, gesture handling and scroll arbitration; the wrapper exposes Content/Full detents and an accessible handle. Dismissal reflects whether local work can be safely retained. Safe-area, keyboard and reduced-motion behavior belong to this presentation layer. Desktop Activities use a resizable panel with the same Activity controller. [Silk](https://silkhq.com/docs/sheet) is an interaction reference, not a runtime dependency.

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

Declared in `Envfile` and checked by `pnpm env:check`.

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
