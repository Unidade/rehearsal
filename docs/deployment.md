# Deployment and recovery

Run from the repository root with standalone pnpm and the existing private key file. `pnpm compose` selects the non-default Compose file after dotenvx loads credentials. Recreate services after changing their configuration during a maintenance window. Restarting retains the old environment. Keep the database and media volume across upgrades.

## Encryption and key distribution

The root `.env` uses [dotenvx v3 ML-KEM-768 with AES-256-GCM](https://dotenvx.com/blog/2026/12/03/post-quantum-encryption.html). Compose settings stay readable. Use the release candidate pinned in `package.json` and `mise.toml`. The npm launcher prefers standalone binaries on PATH. Run `mise install` and check `mise exec -- pnpm exec dotenvx -V` against the pin. Refresh older shells or prefix commands with `mise exec --`.

Install the matching root `.env.keys` on each host through a secure channel with owner-only permissions before deploying. Run `pnpm env:check` and `pnpm env:scan`. Each directory has a [Dotenv.toml policy](https://dotenvx.com/docs/dotenv-toml/) for required values, types, storage and output redaction. Launchers use `dotenvx run --strict --no-exec` to reject loading errors and disable command substitution. Storage rules guide encryption. The scan runs `dotenvx protect --docker` and Secretlint checks the ciphertext prefix for named credentials.

Use `pnpm env:set NAME` to update a credential. The script selects `--algo mlkem768 --custody env-keys`. Keep the previous key separately for rollback with its matching revision. Re-encryption leaves earlier ciphertext in Git history. Rotate provider credentials separately to invalidate those historical values.

## Readiness

```sh
pnpm compose up -d --build --wait
pnpm deploy:check
pnpm deploy:check http://localhost:3001 ws://localhost:7880 rehearsal
```

The default check tests the published database health probe, SPA HTML, entry JavaScript and LiveKit signalling HTTP response. A third argument selects a local Compose project. This also executes the SDK health probe inside the Agent container, where port 8081 reports its LiveKit connection. A missing worker fails this check even if all published endpoints pass. Check `pnpm compose ps` for restart loops and port conflicts. The worker port remains private.

The default stack targets localhost. Remote microphones require a secure context, so a remote deployment uses the [production configuration](#production-deployment), which supplies HTTPS and WSS origins and publishes media separately on TCP 7881 and UDP 7882. The advertised LiveKit node IP must be reachable from the client network. There is no TURN service. Test from each supported network.

Worker registration does not exercise dispatch, provider authentication, WebRTC audio or Evidence. Use a fictional Room to verify draft generation and voice preview independently. For conversation failures see [live diagnostics](live-diagnostics.md). Check provider access for the configured Deepgram, DeepSeek and Fish Audio accounts through dotenvx. Never dump the container environment. Keep the versioned Speech Profile and same-provider retries.

## Request limits and response headers

The API counts requests in memory, per process, over one-minute windows. Counters reset on restart; this assumes the single API instance the stack runs. A signed-in request counts against its user, so Students who share a university network do not share a budget. A request without a session counts against its client address. The values are per minute and configurable in `apps/api/.env`:

| Policy | Counted per | Default | Variable |
| --- | --- | --- | --- |
| General API traffic, signed in | user | 120 | `API_RATE_LIMIT_AUTHENTICATED_PER_MINUTE` |
| General API traffic, no session | client address (IPv6 by /64) | 60 | `API_RATE_LIMIT_ANONYMOUS_PER_MINUTE` |
| Typed Stakeholder turns | Student, per route | 15 | `API_RATE_LIMIT_TYPED_STAKEHOLDER_TURNS_PER_MINUTE` |
| LiveAgent attachments | Student, per route | 10 | `API_RATE_LIMIT_LIVE_ATTACHMENTS_PER_MINUTE` |
| Voice previews and prompt drafts | Instructor, per route | 10 | `API_RATE_LIMIT_INSTRUCTOR_PROVIDER_REQUESTS_PER_MINUTE` |
| Sign-in attempts (Better Auth) | client address, per path | 30 | `API_RATE_LIMIT_SIGN_IN_ATTEMPTS_PER_MINUTE` |

Protected routes refuse a request without a session (401) in the authentication hook, before any quota counts it. Every public `/api` route today is either exempt or Better Auth's, so the anonymous budget is a safeguard for public routes added later. A provider-backed route counts against its own policy instead of the general one. The attachment default allows one full automatic reconnection cycle, which makes up to five attachments in thirty seconds. Health checks, the Rehearsal event stream, the Agent's `/api/live-agent/session` routes and the static SPA and media are never counted. `EventSource` stops reconnecting after any non-200 answer, so the event stream must not be throttled. Better Auth's own limiter covers `/api/auth/*`: 100 requests per 10 seconds by default and the sign-in rule above, and it is always enabled. A refusal is HTTP 429 with `Retry-After` in seconds and the shared `{ message }` body. The SPA shows a Portuguese wait message.

`TRUST_PROXY` decides which client address the API believes. Unset, it is the TCP peer and `X-Forwarded-For` is ignored. Behind exactly one reverse proxy, set it to `1`, or to the proxy's addresses or CIDR ranges. A proxy that appends to `X-Forwarded-For` is required, since the API then trusts its last hop. Better Auth receives the address Fastify resolved and never reads forwarding headers itself. Without a proxy setting, every client behind the proxy shares one address and one budget.

Every response carries a Content-Security-Policy limited to this origin plus the `LIVEKIT_URL` origin for signalling, `Permissions-Policy` allowing the microphone to this origin only, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy: no-referrer` and one year of HSTS without subdomains (ignored over plain HTTP). Recreate the API after changing `LIVEKIT_URL`, or the browser cannot reach LiveKit. The policy allows WebAssembly compilation and `blob:` workers for the avatar decoders, and inline styles for injected component styles. It allows no inline scripts and no third-party origins. A new external asset or script origin needs a policy change.

Request bodies are limited to 1 MiB. Swagger UI and `/documentation/json` are served outside `NODE_ENV=production`, and in production only when `API_DOCUMENTATION_ENABLED=true`. The OpenAPI document is still generated in every environment. With `AI_DEBUG=true` under production, the API logs a warning at startup, because typed Stakeholder replies and prompt drafts are then simulated.

## Production deployment

`pnpm compose:production` merges `deploy/compose.production.yaml` onto the development file, so images, environments and health checks are defined once. It adds a Caddy reverse proxy (`deploy/Caddyfile`) with two HTTPS sites. The application site at `PUBLIC_URL` proxies to Fastify. A separate LiveKit host name carries WSS signalling, because the application site serves the SPA at `/` and `pnpm deploy:check` probes LiveKit's own `/`. Caddy obtains publicly trusted certificates through ACME, so DNS for both names must point at the host and ports 80 and 443 must be reachable. WebRTC media does not pass through the proxy.

Set these in the environment of the shell or service that runs Compose. A value already set there takes precedence over the root `.env`, so production host names need not be committed. The credentials stay in the encrypted root `.env`.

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

A missing value stops Compose before any container starts, naming the variable. `compose:production:check` validates the merged configuration without printing it, since it contains decrypted credentials. It checks published ports, per-service hardening, secure and consistent origins, `TRUST_PROXY` and `AI_DEBUG`. Use `pnpm compose:production` instead of `pnpm compose` for every other command against a production stack, including the maintenance commands below.

Only these ports are published:

| Port | Service | Purpose |
| --- | --- | --- |
| 80/tcp | proxy | ACME challenges and redirects to HTTPS |
| 443/tcp | proxy | Application (HTTPS) and LiveKit signalling (WSS) |
| 7881/tcp | livekit | WebRTC media over TCP fallback |
| 7882/udp | livekit | WebRTC media |

The API, LiveKit's 7880, the Agent's health probe and the database are reachable only on the Compose network. The proxy does not serve `/api/live-agent/*`; the Agent calls the API directly. HTTP/3 is off, because 443/udp is not published. Caddy replaces any client-supplied `X-Forwarded-For` with the address it sees. The API trusts exactly that one hop (`TRUST_PROXY=1`), so rate limits and Better Auth see the real client. Docker's default port publishing preserves the client address. With the userland proxy forced on, every client appears as the bridge gateway and shares one anonymous budget. The proxy streams Rehearsal events without buffering, passes WebSocket upgrades through, and keeps idle upstream connections for 5 seconds, below Fastify's 10-second keep-alive.

Every service drops all Linux capabilities and sets `no-new-privileges`. Each runs on a read-only root filesystem with a 64 MiB `/tmp`, rotates JSON logs at 5 × 10 MB, and restarts unless stopped. Their exceptions:

| Service | User | Added capabilities | Writable | Memory / PIDs |
| --- | --- | --- | --- | --- |
| proxy | root | `NET_BIND_SERVICE` | `caddy_data`, `caddy_config` volumes | 256 MiB / 128 |
| api | root, then `appuser` | `CHOWN`, `DAC_OVERRIDE`, `FOWNER`, `SETGID`, `SETUID` for the `/data` ownership repair before `gosu` | `/data` volume | 1 GiB / 256 |
| agent | `appuser` | none | none | `REHEARSAL_AGENT_MEMORY_LIMIT` / 1024 |
| livekit | 65534 (nobody) | none | none | 1 GiB / 256 |

Measured idle on a local run, the services used about 56 MiB (proxy), 190 MiB (API), 45 MiB (LiveKit) and 800 MiB (Agent). The Agent holds four pre-started job processes of about 200 MiB, and each concurrent conversation adds one. The ceilings contain a runaway process; they are not a capacity plan. Size the Agent ceiling for the expected class, and watch `docker stats` during the first sessions. Stop grace periods are unchanged: 20 seconds for the API and 30 seconds for the Agent's drain and transcript flush.

Keep the `caddy_data` volume: it holds the certificates and the ACME account, and losing it forces re-issuance against the CA's rate limits. To roll back, stop the production stack and start the development configuration. Neither file changes the database volume.

## Browser smoke test

Use a fresh local project and free ports. The override binds to loopback, with separate media ports and a project-scoped volume. The script creates random disposable accounts, publishes a fictional Room and uses the configured providers, which can incur charges. It requires Playwright and Chromium, optionally selected via PLAYWRIGHT_PATH and CHROMIUM_PATH. Run from the root.

```sh
pnpm compose -p rehearsal-smoke -f deploy/compose.smoke.yaml up -d --build --wait
pnpm deploy:check http://localhost:13001 ws://localhost:17880 rehearsal-smoke
pnpm exec node apps/web/scripts/verify-live-turn.mjs rehearsal-smoke
pnpm exec node apps/web/scripts/verify-live-turn.mjs rehearsal-smoke --deny
pnpm exec node apps/web/scripts/verify-live-turn.mjs rehearsal-smoke --reconnect
pnpm compose -p rehearsal-smoke -f deploy/compose.smoke.yaml down
```

The normal run injects the first 1.7 seconds of the Portuguese fixture after greeting playback. A test-only analyser samples the post-gain path every 10 ms. It measures from the scheduled end of input to output signal and includes browser scheduling. The physical microphone and speakers are bypassed. The test then waits for the reply to be stored and toggles mute, waiting for each state. It opens the Atividades tab, checks that editing and opening the confirmation dialog leave the server without answers, then confirms one finalization request. It checks the completed lifecycle, ordered transcript roles, the exact stored Activity Response and that every input track ended. Each step prints a JSON marker with its elapsed time, and a failure names the last step reached. Markers and failures never include payloads, transcripts or credentials. The denial run substitutes a permission error in the preparation preview and checks that Start stays disabled with no input track. It then restores access and uses the preview's own retry. Finally it starts and checks that the same document shows the stopped preview plus one live capture. The volume survives shutdown.

The reconnection run closes the browser's LiveKit signaling socket after the greeting. It waits for the SDK reconnection event before injecting speech and checking the same Evidence and teardown conditions. WebRTC media can continue during this interruption. Test loss of the media route separately.

## Database backups

Use the backup overlay on one production host only. Fastify writes SQLite in WAL mode on the named volume. [Litestream](https://litestream.io/guides/s3-compatible/#cloudflare-r2) shares that volume and ships changes every minute to `rehearsal-backup/production` in Cloudflare R2. Outages can extend the recovery gap. Litestream takes daily snapshots and manages seven days of retention. Keep the bucket private with Standard storage and no object expiration. Keep the cold archive below for media.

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

Drain active Rehearsals before stopping. Compose allows the Agent 30 seconds, including a 15-second SDK drain and up to 12 seconds waiting for pending transcript writes. An abrupt kill can still lose unacknowledged writes. The API gets 20 seconds to close. Check active jobs and unsettled turns before maintenance.

The full-volume archive is the cold backup for media and upgrades; [database backups](#database-backups) run without downtime. Back up the **entire** stopped API volume, including SQLite WAL sidecars, migration metadata and media. Keep archives access-restricted and encrypted outside the repository. The following example uses the default project and a new backup directory.

```sh
umask 077
backup_dir=$(mktemp -d "$HOME/rehearsal-backup.XXXXXXXX")
pnpm compose stop agent api
pnpm compose run --rm --no-deps -T -v "$backup_dir:/backup" api tar -C /data -czf /backup/data.tgz .
pnpm compose start api agent
```

Rehearse restoration against a **new, empty project volume**, never over the current data. Use the matching image version. The API runs generated migrations on startup before starting the server. Keep the original archive as the rollback point. Confirm schema compatibility before any upgrade and reject unknown historical schemas.

```sh
pnpm compose -p rehearsal-restore run --rm --no-deps -T -v "$backup_dir:/backup:ro" api sh -ec 'test -z "$(ls -A /data)" && tar -xzf /backup/data.tgz -C /data && test -d /data/media'
pnpm compose -p rehearsal-restore run --rm --no-deps -T api node --input-type=module -e "import {createClient} from '@libsql/client'; const db=createClient({url:'file:/data/rehearsal.sqlite'}); console.log((await db.execute('PRAGMA integrity_check')).rows,(await db.execute('PRAGMA foreign_key_check')).rows.length)"
```

Require `ok` and zero violations. Validate media digests, account access, Room and Evidence reads on isolated ports before cutover. Keep the original volume for rollback. A database from a newer release may be incompatible with an older image.
