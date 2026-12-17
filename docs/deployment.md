# Deployment and recovery

Run commands from the repository root through the [pnpm scripts](../package.json), which decrypt credentials before calling Compose. Bare `docker compose` passes ciphertext to services.

| File | Adds |
| --- | --- |
| [compose.rehearsal.yaml](../compose.rehearsal.yaml) | `api`, `agent` and `livekit` on localhost. |
| [deploy/compose.production.yaml](../deploy/compose.production.yaml) | Caddy, closed internal ports, read-only and capability-free containers, log rotation, resource limits. |
| [deploy/compose.backup.yaml](../deploy/compose.backup.yaml) | Litestream replication to R2. |
| [deploy/compose.smoke.yaml](../deploy/compose.smoke.yaml) | Isolated ports for the browser smoke test. |

## Credentials

Install the matching `.env.keys` on each host with owner-only permissions. Enter credentials with `pnpm env:set NAME` (`pnpm -s env:set NAME "$value"` in automation). Keep previous keys for rollback and revoke old credentials at the provider. Run `pnpm env:check` and `pnpm env:scan` before deploying, and never print resolved Compose configuration or container environments. If PATH selects another dotenvx, run `mise install` to match the [pin](../mise.toml).

## Local stack

```sh
pnpm compose up -d --build --wait
pnpm deploy:check http://localhost:3001 ws://localhost:7880 rehearsal
```

`deploy:check` probes health, the SPA, its entry script and LiveKit signalling; the project-name argument also checks Agent registration. Arguments default to `PUBLIC_URL` and `LIVEKIT_URL`.

## Production

Point two DNS names at the host, one for the app and one for LiveKit. Open TCP 80 and 443, plus TCP 7881 and UDP 7882 for media. Clients must reach `LIVEKIT_NODE_IP` directly: there is no TURN relay. Export these in the deploying environment; they override the root `.env`.

| Variable | Value |
| --- | --- |
| `PUBLIC_URL` | The `https://` origin Students open. |
| `LIVEKIT_HOSTNAME` | LiveKit's own host name. |
| `LIVEKIT_URL` | `wss://` plus `LIVEKIT_HOSTNAME`. |
| `LIVEKIT_NODE_IP` | The public address clients send media to. |
| `REHEARSAL_TLS` | ACME contact email, or `internal` for a test. |
| `REHEARSAL_AGENT_MEMORY_LIMIT` | Optional, default `4g`: about 800 MiB idle plus 200 MiB per conversation. |

```sh
pnpm compose:production:check
pnpm compose:production up -d --build --wait
pnpm deploy:check
```

Use `pnpm compose:production` for every operation, adding `-f deploy/compose.backup.yaml` when backups are enabled. Recreate services after configuration changes; a restart keeps the old environment. Keep the `caddy_data` volume for certificates.

Caddy answers 404 for `/api/live-agent/*`, and Fastify trusts one proxy hop for client addresses. Rate limits default in [the API environment schema](../apps/api/src/config/environment.ts) (`API_RATE_LIMIT_*`) and are per process; Compose does not pass them, so set them on the `api` service to change them. Bodies are limited to 1 MiB, and the OpenAPI UI needs `API_DOCUMENTATION_ENABLED=true` in production.

## Browser smoke test

Needs Playwright and Chromium (`PLAYWRIGHT_PATH`, `CHROMIUM_PATH`). **It calls live providers, which can incur charges.**

```sh
pnpm compose -p rehearsal-smoke -f deploy/compose.smoke.yaml up -d --build --wait
pnpm exec node apps/web/scripts/verify-live-turn.mjs rehearsal-smoke             # voice turn to submission
pnpm exec node apps/web/scripts/verify-live-turn.mjs rehearsal-smoke --deny      # microphone denial
pnpm exec node apps/web/scripts/verify-live-turn.mjs rehearsal-smoke --reconnect # signalling reconnect
pnpm exec node apps/web/scripts/verify-live-turn.mjs rehearsal-smoke --turns=30  # sustained voice turns
pnpm compose -p rehearsal-smoke -f deploy/compose.smoke.yaml down
```

## Database backups

Litestream syncs the WAL to the private R2 bucket `rehearsal-backup/production` every minute, with daily snapshots kept seven days. It covers the database only; media needs a [cold archive](#cold-archive). Run one sidecar per prefix, never two writers. To set up or rotate an [R2 token](https://developers.cloudflare.com/r2/api/tokens/):

```sh
pnpm -s env:set CF_ACCOUNT_ID "$account_id" --plain
pnpm env:set R2_ACCESS_KEY
pnpm env:set R2_SECRET_KEY
pnpm compose:production -f deploy/compose.backup.yaml up -d
```

Restore into an empty project volume with the same release, then check integrity. Add `-timestamp <UTC RFC 3339>` before the path for point-in-time recovery.

```sh
pnpm compose -f deploy/compose.backup.yaml -p rehearsal-restore run --rm --no-deps backup restore /data/rehearsal.sqlite
pnpm compose -p rehearsal-restore run --rm --no-deps -T api node --input-type=module -e "import {createClient} from '@libsql/client'; const db=createClient({url:'file:/data/rehearsal.sqlite'}); console.log((await db.execute('PRAGMA integrity_check')).rows,(await db.execute('PRAGMA foreign_key_check')).rows.length)"
```

Require `ok` and zero foreign-key violations, stop the original writer, and keep the old volume for rollback.

## Cold archive

Drain active Rehearsals, then archive all of `/data` (database, WAL sidecars, `media/`) and store it encrypted outside the repository. Without backups, drop the `-f` file and the `backup` service.

```sh
umask 077; backup_dir=$(mktemp -d "$HOME/rehearsal-backup.XXXXXXXX")
pnpm compose:production -f deploy/compose.backup.yaml stop agent backup api
pnpm compose:production -f deploy/compose.backup.yaml run --rm --no-deps -T -v "$backup_dir:/backup" api tar -C /data -czf /backup/data.tgz .
pnpm compose:production -f deploy/compose.backup.yaml start api agent backup
```

Restore only into a new, empty project volume with the matching image, then run the integrity check above and verify media, sign-in and Evidence before cutover:

```sh
pnpm compose -p rehearsal-restore run --rm --no-deps -T -v "$backup_dir:/backup:ro" api sh -ec 'test -z "$(ls -A /data)" && tar -xzf /backup/data.tgz -C /data && test -d /data/media'
```

## Upgrades

Take a cold archive first: the API applies migrations at start, and a newer database may not open with an older image. For dependencies, run `pnpm -r outdated` and `pnpm audit`, upgrade one group per pull request (security fixes first; LiveKit Agents and its plugins together; Better Auth on one version across API and SPA), and run `pnpm verify`. Keep the root `turbo` version exact: the Dockerfiles read it.
