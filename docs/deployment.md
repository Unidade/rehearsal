# Deployment and recovery

Rehearsal ships as one Docker Compose project. Run every command from the repository root through the [pnpm scripts](../package.json): they decrypt credentials with dotenvx before calling Compose. Bare `docker compose` passes ciphertext to the services.

## Topology

```mermaid
flowchart LR
  users(["Browsers"])
  subgraph host["Host"]
    proxy["proxy<br/>Caddy :80 :443"]
    api["api<br/>Fastify :3001"]
    livekit["livekit<br/>:7880 signalling"]
    agent["agent<br/>worker, no port"]
    backup["backup<br/>Litestream, optional"]
    data[("rehearsal_data<br/>/data")]
  end
  r2[("Cloudflare R2")]

  users -->|"PUBLIC_URL (HTTPS)"| proxy
  users -->|"LIVEKIT_HOSTNAME (WSS)"| proxy
  users <-->|"7881/tcp, 7882/udp<br/>to LIVEKIT_NODE_IP"| livekit
  proxy --> api
  proxy --> livekit
  api --> data
  api --> livekit
  agent --> livekit
  agent -->|"http://api:3001/api/live-agent/*"| api
  backup --> data
  backup --> r2
```

| File | Adds |
| --- | --- |
| [compose.rehearsal.yaml](../compose.rehearsal.yaml) | `api`, `agent` and `livekit` on localhost. Used alone for local and smoke stacks. |
| [deploy/compose.production.yaml](../deploy/compose.production.yaml) | Caddy, closed internal ports, read-only root filesystems, dropped capabilities, log rotation, memory and PID limits, required production variables. |
| [deploy/compose.backup.yaml](../deploy/compose.backup.yaml) | The Litestream sidecar ([settings](../deploy/litestream.yml)). |
| [deploy/compose.smoke.yaml](../deploy/compose.smoke.yaml) | Isolated ports for the browser smoke test. |

The `api` image builds the web client and the API, runs migrations at start and then serves both. The `agent` image holds only the worker. Both are multi-stage builds from `turbo prune` output and run as a non-root user.

## Credentials

Install the matching `.env.keys` privately on each host with owner-only permissions. If PATH selects another dotenvx binary, run `mise install` and compare `mise exec -- pnpm exec dotenvx -V` with the [pin](../mise.toml).

Enter a credential at the prompt with `pnpm env:set NAME`; for automation use `pnpm -s env:set NAME "$value"` so pnpm does not echo it. Keep previous keys with their matching revisions for rollback, and revoke old credentials at the provider to invalidate historical copies.

Run `pnpm env:check` and `pnpm env:scan` before deploying. Do not print resolved Compose configuration or container environments.

## Local stack

```sh
pnpm compose up -d --build --wait
pnpm deploy:check
pnpm deploy:check http://localhost:3001 ws://localhost:7880 rehearsal
```

`pnpm deploy:check` probes database health, the SPA HTML, its entry JavaScript and LiveKit signalling as a browser would. It uses `PUBLIC_URL` and `LIVEKIT_URL` unless the first two arguments override them. A third argument, the Compose project name, also checks that the Agent registered on the local Docker host.

Then use a fictional Room to test draft generation, a voice preview, a live turn and stored Evidence, and check microphone access from each supported network. See [live diagnostics](live-diagnostics.md).

## Production

Point two DNS names at the host, one for the app and one for LiveKit. Open TCP 80 and 443 for Caddy, and TCP 7881 and UDP 7882 for LiveKit media. Clients must reach `LIVEKIT_NODE_IP` directly: there is no TURN relay.

Export these in the deploying shell or service; they override the root `.env`.

| Variable | Value |
| --- | --- |
| `PUBLIC_URL` | The `https://` origin Students open. |
| `LIVEKIT_HOSTNAME` | LiveKit's host name, different from the app's. |
| `LIVEKIT_URL` | `wss://` plus `LIVEKIT_HOSTNAME`. |
| `LIVEKIT_NODE_IP` | The public address clients send media to. |
| `REHEARSAL_TLS` | The ACME contact email, or `internal` for Caddy's local CA in a test. |
| `REHEARSAL_AGENT_MEMORY_LIMIT` | Optional. Voice worker memory ceiling, default `4g`: about 800 MiB idle plus about 200 MiB per concurrent conversation. |

```sh
pnpm compose:production:check
pnpm compose:production up -d --build --wait
pnpm deploy:check
```

Use `pnpm compose:production` for every production operation. With [backups](#database-backups) enabled, add `-f deploy/compose.backup.yaml` to every command, including startup.

Caddy terminates HTTPS and WSS and answers 404 for `/api/live-agent/*`, which only the Agent uses over the Compose network. Fastify trusts exactly one proxy hop for client addresses; check rate-limit keys again if the network in front changes. Keep the `caddy_data` volume: it holds certificates and the ACME account.

Recreate a service after changing its configuration (`up -d`); a restart keeps the old environment. Recreate the API after changing `LIVEKIT_URL`, which also feeds the browser's Content-Security-Policy.

## Request limits

- Per-minute budgets default in [the API environment schema](../apps/api/src/config/environment.ts) (`API_RATE_LIMIT_*`): 120 signed-in requests per user, 60 anonymous requests per address, and lower budgets for typed Stakeholder turns, live attachments, Instructor provider calls and sign-in. Compose does not pass these variables, so containers use the defaults; add them to the `api` service environment to change them.
- Counters are per process and reset on restart. Refusals are HTTP 429 with `Retry-After`. Health, the Rehearsal event stream and Agent routes are exempt.
- Request bodies are limited to 1 MiB. The OpenAPI UI is off in production unless `API_DOCUMENTATION_ENABLED=true`.
- The browser policy restricts microphone access to the app origin and allows connections to the configured LiveKit origin.

## Browser smoke test

Run against a fresh, isolated project with Playwright and Chromium available (`PLAYWRIGHT_PATH`, `CHROMIUM_PATH`). The [script](../apps/web/scripts/verify-live-turn.mjs) creates disposable accounts and a fictional Room. **It calls live providers, which can incur charges.**

```sh
pnpm compose -p rehearsal-smoke -f deploy/compose.smoke.yaml up -d --build --wait
pnpm deploy:check http://localhost:13001 ws://localhost:17880 rehearsal-smoke
pnpm exec node apps/web/scripts/verify-live-turn.mjs rehearsal-smoke
pnpm exec node apps/web/scripts/verify-live-turn.mjs rehearsal-smoke --deny
pnpm exec node apps/web/scripts/verify-live-turn.mjs rehearsal-smoke --reconnect
pnpm compose -p rehearsal-smoke -f deploy/compose.smoke.yaml down
```

The three runs cover a recorded voice turn through final submission, microphone denial and retry, and signalling reconnection. `down` keeps the project volume. Test physical devices and media loss separately.

## Database backups

The Litestream sidecar replicates SQLite to the private R2 bucket `rehearsal-backup` under the `production` prefix: WAL sync every minute, a daily snapshot and seven days of retention. An outage widens the recovery gap. Use Standard storage with no object expiration. Replication covers the database only; media needs a [cold archive](#cold-archive).

To rotate credentials or move to a new account, create an [R2 Object Read & Write token](https://developers.cloudflare.com/r2/api/tokens/) scoped to the bucket, then:

```sh
pnpm -s env:set CF_ACCOUNT_ID "$account_id" --plain
pnpm env:set R2_ACCESS_KEY
pnpm env:set R2_SECRET_KEY
pnpm compose:production -f deploy/compose.backup.yaml up -d
pnpm compose:production -f deploy/compose.backup.yaml logs --tail 50 backup
```

Watch for sync errors and a growing WAL. Run one sidecar per prefix and never start a second writer against the same one. Stop the sidecar together with the API before a cold archive or any volume change.

### Restore from R2

Restore into an empty project volume with the same release, before the API starts on it. Practise this regularly in an isolated project, without the sidecar. For point-in-time recovery add `-timestamp <UTC RFC 3339>` before the database path.

```sh
pnpm compose -f deploy/compose.backup.yaml -p rehearsal-restore run --rm --no-deps backup restore /data/rehearsal.sqlite
pnpm compose -p rehearsal-restore run --rm --no-deps -T api node --input-type=module -e "import {createClient} from '@libsql/client'; const db=createClient({url:'file:/data/rehearsal.sqlite'}); console.log((await db.execute('PRAGMA integrity_check')).rows,(await db.execute('PRAGMA foreign_key_check')).rows.length)"
```

Require `ok` and zero foreign-key violations, then check recent records and media. On a replacement host, start the stack with the restored project name and make sure the original writer is stopped. Keep the old volume for rollback.

## Cold archive

Drain active Rehearsals and wait for pending transcript writes first. Archive all of `/data`: the database, its WAL sidecars and `media/`. Store the archive encrypted outside the repository. Without replication, drop `-f deploy/compose.backup.yaml` and the `backup` service from these commands.

```sh
umask 077
backup_dir=$(mktemp -d "$HOME/rehearsal-backup.XXXXXXXX")
pnpm compose:production -f deploy/compose.backup.yaml stop agent backup api
pnpm compose:production -f deploy/compose.backup.yaml run --rm --no-deps -T -v "$backup_dir:/backup" api tar -C /data -czf /backup/data.tgz .
pnpm compose:production -f deploy/compose.backup.yaml start api agent backup
```

Restore only into a **new, empty project volume** with the matching image version, never over current data:

```sh
pnpm compose -p rehearsal-restore run --rm --no-deps -T -v "$backup_dir:/backup:ro" api sh -ec 'test -z "$(ls -A /data)" && tar -xzf /backup/data.tgz -C /data && test -d /data/media'
pnpm compose -p rehearsal-restore run --rm --no-deps -T api node --input-type=module -e "import {createClient} from '@libsql/client'; const db=createClient({url:'file:/data/rehearsal.sqlite'}); console.log((await db.execute('PRAGMA integrity_check')).rows,(await db.execute('PRAGMA foreign_key_check')).rows.length)"
```

Require `ok` and zero violations, then check media digests, sign-in, Room and Evidence reads on isolated ports before cutover. Keep the archive as the rollback point.

## Upgrades

Preserve the data volume. The API applies generated migrations at start, so take a cold archive first and confirm schema compatibility before upgrading. A database written by a newer release may not open with an older image.
