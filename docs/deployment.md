# Deployment and recovery

Run commands from the repository root. The [pnpm scripts](../package.json) load credentials through dotenvx before selecting the [Compose file](../compose.rehearsal.yaml). Bare Compose can pass ciphertext to services.

## Credentials

Install the matching `.env.keys` privately on each host with owner-only permissions. If PATH selects another dotenvx binary, run `mise install` and compare `mise exec -- pnpm exec dotenvx -V` with the [pin](../mise.toml).

Use `pnpm env:set NAME` to enter a credential at the prompt. For automation use `pnpm -s env:set NAME "$value"` to suppress pnpm command echo. Keep previous keys with matching revisions for rollback. Revoke old credentials at the provider to invalidate historical copies.

Run `pnpm env:check` and `pnpm env:scan` before deployment. Avoid printing resolved Compose configuration or container environments.

## Readiness

```sh
pnpm compose up -d --build --wait
pnpm deploy:check
pnpm deploy:check http://localhost:3001 ws://localhost:7880 rehearsal
```

The stack defaults to localhost. For remote access use [production deployment](#production-deployment).

`pnpm deploy:check` probes database health, SPA HTML, entry JavaScript and LiveKit signalling from the browser host. It uses `PUBLIC_URL` and `LIVEKIT_URL` unless overridden by the first two arguments. The last example adds an Agent registration check on the local Docker host. Substitute the actual project name for `rehearsal`.

Use a fictional Room to test draft generation, voice preview, a live turn and stored Evidence. Check microphone access and media from each supported network. See [live diagnostics](live-diagnostics.md).

## Request limits and response headers

[API settings](../apps/api/.env) define per-minute budgets. Counters are process-local and reset on restart. Signed-in traffic counts per user. Provider routes have separate per-route budgets. Better Auth limits sign-in by client address. Respect `Retry-After` on HTTP 429 and keep the Rehearsal event stream exempt from throttling.

The API limits bodies to 1 MiB. Production API docs require `API_DOCUMENTATION_ENABLED=true`. The browser policy restricts microphone access to the app origin and permits signalling to the configured LiveKit origin. Recreate the API after changing `LIVEKIT_URL`.

## Production deployment

Point two DNS names at the host. Open TCP 80 and 443 for [Caddy](../deploy/Caddyfile) and TCP 7881 and UDP 7882 for direct LiveKit media. Clients must reach the advertised node IP. There is no TURN relay.

Export these settings in the deploying shell or service. They override the root `.env`.

| Variable | Value |
| --- | --- |
| `PUBLIC_URL` | The `https://` origin students open. |
| `LIVEKIT_URL` | `wss://` plus `LIVEKIT_HOSTNAME`. |
| `LIVEKIT_HOSTNAME` | LiveKit's own host name, different from the application's. |
| `LIVEKIT_NODE_IP` | The public address clients send media to. |
| `REHEARSAL_TLS` | The ACME contact email, or `internal` for Caddy's local CA in a test. |
| `REHEARSAL_AGENT_MEMORY_LIMIT` | Optional voice worker memory ceiling, default `4g`. |

```sh
pnpm compose:production:check
pnpm compose:production up -d --build --wait
pnpm deploy:check
```

Use `pnpm compose:production` for all production operations. It applies the [production overlay](../deploy/compose.production.yaml). For [R2 replication](#database-backups) include `-f compose.backup.yaml` on every production Compose command, including startup.

Caddy terminates HTTPS and WSS and keeps `/api/live-agent/*` private. Fastify trusts one proxy hop. If the network topology changes, verify client addresses before relying on IP limits. Preserve `caddy_data` for certificates and the ACME account.

## Browser smoke test

Use a fresh local project with Playwright and Chromium (`PLAYWRIGHT_PATH`, `CHROMIUM_PATH`). The [test](../apps/web/scripts/verify-live-turn.mjs) creates disposable accounts and a fictional Room. **Live provider calls can incur charges.**

```sh
pnpm compose -p rehearsal-smoke -f deploy/compose.smoke.yaml up -d --build --wait
pnpm deploy:check http://localhost:13001 ws://localhost:17880 rehearsal-smoke
pnpm exec node apps/web/scripts/verify-live-turn.mjs rehearsal-smoke
pnpm exec node apps/web/scripts/verify-live-turn.mjs rehearsal-smoke --deny
pnpm exec node apps/web/scripts/verify-live-turn.mjs rehearsal-smoke --reconnect
pnpm compose -p rehearsal-smoke -f deploy/compose.smoke.yaml down
```

The runs cover a recorded voice turn through final submission, microphone denial and retry, and signalling reconnection. Test physical devices and media loss separately. Shutdown preserves the project volume.

## Database backups

Run one [Litestream sidecar](../compose.backup.yaml) per R2 prefix. [Replication settings](../litestream.yml) target `rehearsal-backup/production` every minute with daily snapshots and seven days of retention. Outages widen the recovery gap. Keep the bucket private with Standard storage and no object expiration. Media requires a [cold archive](#maintenance-and-restore).

For credential rotation, create an [R2 Object Read & Write token](https://developers.cloudflare.com/r2/api/tokens/) scoped to this bucket. The root .env already contains the encrypted keys. For a new account, store the account ID as plaintext and enter the S3 access key ID and secret at the encrypted prompts.

```sh
pnpm -s env:set CF_ACCOUNT_ID "$account_id" --plain
pnpm env:set R2_ACCESS_KEY
pnpm env:set R2_SECRET_KEY
pnpm compose:production -f compose.backup.yaml up -d
pnpm compose:production -f compose.backup.yaml logs --tail 50 backup
```

Include `-f compose.backup.yaml` on subsequent production Compose commands. Watch for sync errors and growing WAL files. Stop the sidecar with the API before cold archives or volume changes. Never start a second writer against the same prefix.

### Restore from R2

Before starting the API on a replacement host, restore into an empty project volume. Use the same release. Run this drill periodically in an isolated project. Omit the sidecar when testing the recovered API. For point-in-time recovery add `-timestamp` with a UTC RFC 3339 value before the database path.

```sh
pnpm compose -f compose.backup.yaml -p rehearsal-restore run --rm --no-deps backup restore /data/rehearsal.sqlite
pnpm compose -p rehearsal-restore run --rm --no-deps -T api node --input-type=module -e "import {createClient} from '@libsql/client'; const db=createClient({url:'file:/data/rehearsal.sqlite'}); console.log((await db.execute('PRAGMA integrity_check')).rows,(await db.execute('PRAGMA foreign_key_check')).rows.length)"
```

Require `ok` and zero foreign key violations. Check recent records and media before cutover. Keep the old volume for rollback. On a replacement host use the restored project name for startup and ensure the original writer is stopped.

## Maintenance and restore

Drain active Rehearsals and wait for pending transcript writes. Preserve the data volume across upgrades. Recreate services after configuration changes because restarting retains the old environment.

Archive all of `/data`, including SQLite sidecars and media. Store the archive encrypted outside the repository. This example assumes production with replication. Omit `-f compose.backup.yaml` and the `backup` service if replication is disabled.

```sh
umask 077
backup_dir=$(mktemp -d "$HOME/rehearsal-backup.XXXXXXXX")
pnpm compose:production -f compose.backup.yaml stop agent backup api
pnpm compose:production -f compose.backup.yaml run --rm --no-deps -T -v "$backup_dir:/backup" api tar -C /data -czf /backup/data.tgz .
pnpm compose:production -f compose.backup.yaml start api agent backup
```

Rehearse restoration against a **new, empty project volume**, never over the current data. Use the matching image version. The API runs generated migrations on startup before starting the server. Keep the original archive as the rollback point. Confirm schema compatibility before any upgrade and reject unknown historical schemas.

```sh
pnpm compose -p rehearsal-restore run --rm --no-deps -T -v "$backup_dir:/backup:ro" api sh -ec 'test -z "$(ls -A /data)" && tar -xzf /backup/data.tgz -C /data && test -d /data/media'
pnpm compose -p rehearsal-restore run --rm --no-deps -T api node --input-type=module -e "import {createClient} from '@libsql/client'; const db=createClient({url:'file:/data/rehearsal.sqlite'}); console.log((await db.execute('PRAGMA integrity_check')).rows,(await db.execute('PRAGMA foreign_key_check')).rows.length)"
```

Require `ok` and zero violations. Validate media digests, account access, Room and Evidence reads on isolated ports before cutover. Keep the original volume for rollback. A database from a newer release may be incompatible with an older image.
