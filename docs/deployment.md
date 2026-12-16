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

Create an [R2 Object Read & Write token](https://developers.cloudflare.com/r2/api/tokens/) scoped to this bucket. Store the account ID as plaintext and enter the S3 access key ID and secret at the encrypted prompts.

```sh
pnpm -s env:set CF_ACCOUNT_ID "$account_id" --plain
pnpm env:set R2_ACCESS_KEY
pnpm env:set R2_SECRET_KEY
pnpm compose -f compose.backup.yaml up -d
pnpm compose -f compose.backup.yaml logs --tail 50 backup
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
