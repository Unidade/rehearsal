# @rehearsal/api

The Fastify server: authentication, authorization, Rehearsal domain rules, AI
orchestration, and SQLite persistence through Drizzle. See [the shared vocabulary](../../CONTEXT.md) for domain terms.

## Running it

From the repository root:

```sh
pnpm install
pnpm --filter @rehearsal/api setup   # migrate, then bootstrap an Instructor
pnpm --filter @rehearsal/api dev     # http://localhost:3001
```

`dev`, `test`, and the CLI scripts run through dotenvx, which decrypts the root
`.env` with `.env.keys` and checks `apps/api/.env` against `apps/api/Dotenv.toml`. Account provisioning and the development reset are
documented in [the CLI guide](scripts/README.md).

## Schema changes

Edit the owning Drizzle schema and structural guards, then generate a migration:

```sh
pnpm --filter @rehearsal/api db:generate
pnpm --filter @rehearsal/api db:migrate
```

The generator finalizes SQLite `NO ACTION` FKs as deferred and includes persistent structural guards from `src/db/schema-guards.sql`. Review the generated SQL, particularly table rebuilds, before applying it. A guard-only change needs a new migration containing its drop/create statements; do not use `drizzle-kit push`. The baseline installs the current schema directly into an empty database.

Startup provisions approved visual files and versioned speech pipelines. It copies media to the `media/` directory beside the SQLite file, verifies SHA-256 digests, and refuses replacing an existing version's content. Preserve that directory with the database. Catalog flags control future selection; digest URLs retain historical visuals. [The data model](../../docs/data-model.md) describes naming, relationships, constraints, and persistence boundaries.

## HTTP contracts

Routes use `@rehearsal/shared/contracts/<domain>` for request and response
schemas. Commands reject unknown fields, including nested inputs, with 400
before persistence. Coded errors declare their exact details; serialization
failures return JSON `{ message: "Internal server error" }` with status 500.
See [transport](src/transport/README.md) for the implemented Result-to-HTTP error path.

## Serving the web SPA

Fastify serves the web build from its own origin (`src/plugins/app/web-client.ts`),
so the browser needs no CORS and the session cookie authenticates every call.

- Built files are served as they are: hashed chunks under `/static/` are
  cached as immutable, and `index.html` and other public files revalidate.
- A browser document navigation that no file or route answers gets
  `index.html`, so deep links reach the client router. Paths under `/api`,
  `/assets`, `/static`, and `/documentation` never do: a miss there, any other
  method, or a non-document request is a JSON 404.
- Only `/api/*` requires a session, except `/api/auth/*`, `/api/health`, and the
  token-authenticated `/api/live-agent/*`. API responses are `private, no-store`.
- Better Auth trusts only `PUBLIC_URL` as an origin, and checks the Origin of
  every cookie-bearing auth command.

`WEB_CLIENT_ROOT` locates the build; unset, it is the workspace's
`apps/web/dist`, and the API runs without a SPA when that build is missing (Vite
serves it in host development). A set `WEB_CLIENT_ROOT` without `index.html`
fails the boot.

## Runtime observability

- Every response carries `x-request-id` (an accepted UUIDv4 or a generated UUID), logged as `reqId`.
- `src/shared/observability/` keeps per-process, in-memory duration histograms and counters for HTTP routes, LiveKit calls, Live Agent attachments and the SQLite writer queue, with closed label sets capped at 256 series each. No SQL text, parameters or identifiers enter it.
- An `operational metrics snapshot` log line, including CPU, memory and event-loop delay, is written every five minutes and at shutdown. There is no metrics endpoint, and counts reset on restart.
- Percentiles are conservative bucket ceilings (p50, p95 and p99 after 2, 20 and 100 observations). Difference counts within one process lifetime for rates.

Remaining API work is in [remaining work](../../docs/remaining-work.md); the request path is traced in [the architecture guide](../../docs/architecture.md).
