# Deployment and recovery

Run from the repository root with standalone pnpm and the existing private key file. `pnpm compose` selects the non-default Compose file after dotenvx loads credentials. Recreate services after changing their configuration during a maintenance window. Restarting retains the old environment. Keep the database and media volume across upgrades.

## Readiness

```sh
pnpm compose up -d --build --wait
pnpm deploy:check
pnpm deploy:check http://localhost:3001 ws://localhost:7880 rehearsal
```

The default check tests the published database health probe, SPA HTML, entry JavaScript and LiveKit signalling HTTP response. A third argument selects a local Compose project. This also executes the SDK health probe inside the Agent container, where port 8081 reports its LiveKit connection. A missing worker fails this check even if all published endpoints pass. Check `pnpm compose ps` for restart loops and port conflicts. The worker port remains private.

The default stack targets localhost. Remote microphones require a secure context. Supply browser-reachable HTTPS and WSS origins, trusted certificates and an advertised LiveKit node IP reachable from the client network. Forward media separately on TCP 7881 and UDP 7882. The local configuration has no TURN service. Test from each supported network.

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

## Maintenance and restore

Drain active Rehearsals before stopping. Compose allows the Agent 30 seconds, including a 15-second SDK drain and up to 12 seconds waiting for pending transcript writes. An abrupt kill can still lose unacknowledged writes. The API gets 20 seconds to close. Check active jobs and unsettled turns before maintenance.

Back up the **entire** stopped API volume, including SQLite WAL sidecars, migration metadata and media. Keep archives access-restricted and encrypted outside the repository. The following example uses the default project and a new backup directory.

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
