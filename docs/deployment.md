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

SQLite on the API volume is the only runtime database. The API and the Agent never read or write a backup, and nothing restores one automatically. The profile-gated `backup` Compose service copies the database while the API keeps serving. It is the only service that receives the Turso values.

```sh
pnpm compose run --rm --build backup
```

A run takes an exclusive lock in the backup directory. The operating system releases it if the process dies, so overlapping runs refuse to start and a killed run never blocks the next one. The run then:

1. Writes a new file with `VACUUM INTO`, a transactionally consistent copy made in one read transaction. In WAL mode the API's writers are not blocked. The live file is never copied directly.
2. Converts the copy to WAL mode and checkpoints it, so the file stands alone.
3. Requires `PRAGMA integrity_check` to report `ok`, `PRAGMA foreign_key_check` to report nothing, and migration metadata to be present. A copy that fails is deleted.
4. Writes a manifest beside the snapshot with its time, size, SHA-256, page size, migration metadata and the row count of every table. The manifest is written last; a snapshot without one is incomplete and is removed by the next run, as are partial files.
5. Keeps the newest local snapshots and deletes older ones, only after the new one is complete.
6. With Turso configured, uploads the snapshot to a new database in the backup group. It verifies the copy through Turso's read-only query API: migration count, latest migration and every table's row count must match the manifest. Only then does it delete copies beyond the retention count. A failed attempt deletes the database it created and is retried once. The job deletes only databases in its group whose names it generates, `rehearsal-backup-<UTC time>-<suffix>`.

Each step prints a JSON line with names, sizes, checksums and counts; never tokens, URLs with credentials or row contents. The exit status is 0 when every step completed, 1 when any did not, and 2 for invalid configuration. An off-site failure keeps the new local snapshot and every earlier copy. Requests time out after 30 seconds and retry network failures, 429 and 5xx responses up to three times. The whole run is bounded by `REHEARSAL_BACKUP_TIMEOUT_SECONDS`.

Schedule it from the host, never inside the API. `--build` keeps the job's image in step with the deployed checkout; a cached build adds a few seconds. A systemd example, with paths and user adjusted to the deployment:

```ini
# rehearsal-backup.service
[Service]
Type=oneshot
User=rehearsal
WorkingDirectory=/srv/rehearsal
ExecStart=/usr/bin/env pnpm compose run --rm --build backup
TimeoutStartSec=45min

# rehearsal-backup.timer
[Timer]
OnCalendar=*-*-* 00/6:00:00
RandomizedDelaySec=10min
Persistent=true

[Install]
WantedBy=timers.target
```

A failed run marks the unit failed; check `systemctl --failed` and the unit's journal.

| Variable | Default | Meaning |
| --- | --- | --- |
| `REHEARSAL_BACKUP_LOCAL_RETENTION` | `2` | Local snapshots kept |
| `REHEARSAL_BACKUP_REMOTE_RETENTION` | `3` | Verified Turso copies kept |
| `REHEARSAL_BACKUP_TIMEOUT_SECONDS` | `1800` | Bound on one run |
| `REHEARSAL_BACKUP_VOLUME` | `rehearsal_backups` | A host directory for local snapshots instead of the named volume |
| `REHEARSAL_BACKUP_TURSO_ORGANIZATION` | unset | Turso organization slug |
| `REHEARSAL_BACKUP_TURSO_GROUP` | unset | A group that holds only this deployment's copies |
| `REHEARSAL_BACKUP_TURSO_API_TOKEN` | unset | Encrypted platform API token |

Set all three Turso values or none; without them the job keeps local snapshots only. To enable the off-site copy:

1. Create a Turso group used only for these copies, one per deployment.
2. Mint a platform API token restricted to that group (`turso auth api-tokens mint` with `--org` and `--group`). The job creates, lists and deletes databases and mints short-lived database tokens in the group; it never needs organization-wide access.
3. Store the token encrypted with `pnpm env:set REHEARSAL_BACKUP_TURSO_API_TOKEN`, and the organization and group as plaintext with `pnpm -s env:set NAME value --plain`.
4. Run the job once and check that `off-site-copy-verified` appears.

Turso's Free plan lists 100 databases and 5 GB of storage. The job holds the retained copies plus one during a run, so with the default retention a database up to about 1.2 GB fits. Verification reads every row once per run, about 120 times the row count per month at four runs a day, against the plan's monthly rows read. Turso documents no upload size limit for the HTTP upload. Turso's embedded replicas and Sync are not used: replicas send writes to a remote primary, and Sync merges in both directions. [Litestream](https://litestream.io/) with S3-compatible storage would ship every WAL change continuously instead of every six hours. It would replace the off-site step, not run beside it.

The copy competes with the API's commits for disk writes. One write transaction every 20 ms through the API's write path, on a nearly full laptop SSD:

| Database | Backup run | Write p95 alone / during | Slowest write during |
| --- | --- | --- | --- |
| 200 MB, backups on the same disk | 2 s | 8 ms / 19 ms | 64 ms |
| 1 GB, backups on the same disk | 15 s and 26 s in two runs | 9 ms / 24 ms in the first | 8.1 s and 19.8 s |
| 1 GB, copy written to a RAM filesystem | 4 s | not recorded | under 50 ms |

The long stalls come from the copy's writes on the disk the API commits to, not from SQLite locking. Watch `byteSize` in the job's output. Above a few hundred megabytes, set `REHEARSAL_BACKUP_VOLUME` to a directory on another disk, or schedule runs outside class sessions. The directory must be writable by the image's `appuser`; `pnpm compose run --rm backup id -u` prints its UID. `pnpm --filter @rehearsal/api db:backup:measure --size-mb 1000` repeats the measurement on a synthetic database.

### Restore

A restore builds a new file and proves this image can run on it. It never touches `/data`:

```sh
pnpm compose run --rm --build backup node scripts/restore-database.ts --list
pnpm compose run --rm --build backup node scripts/restore-database.ts --snapshot /backups/<name>.sqlite --output /backups/restore-candidate.sqlite
pnpm compose run --rm --build backup node scripts/restore-database.ts --turso-database <name> --output /backups/restore-candidate.sqlite
```

The output path must not exist. The command:

1. Checks a local snapshot against the SHA-256 in its manifest, or loads a Turso copy from its SQL dump.
2. Requires integrity and foreign-key checks to pass.
3. Refuses migrations this image does not ship, which means a backup from a newer release.
4. Applies this image's newer migrations to the candidate, as the API does at startup.
5. Selects from every table of the image's schema.

Restoring a Turso copy uses its documented dump endpoint. It is tested against a local stand-in only, so rehearse it once with the deployment's credentials before relying on it.

Cut over in a maintenance window, with the same release the candidate was checked against. The current database moves to a rollback directory on the same volume:

```sh
pnpm compose stop agent api
pnpm compose run --rm -T backup sh -ec 'rollback=/data/rollback-$(date -u +%Y%m%dT%H%M%SZ); mkdir "$rollback"; for f in /data/rehearsal.sqlite /data/rehearsal.sqlite-wal /data/rehearsal.sqlite-shm; do if [ -e "$f" ]; then mv "$f" "$rollback/"; fi; done; cp /backups/restore-candidate.sqlite /data/rehearsal.sqlite; echo "$rollback"'
pnpm compose up -d --wait
pnpm deploy:check
```

To roll back, stop the same services, move the restored files aside into a new directory the same way, move the files from the printed rollback directory back to `/data`, and start again. Remove a rollback directory only after the restored database has served correctly.

A snapshot holds only the database. `media/` holds the approved catalog, content-addressed and rewritten from the image at every API start, so a database restore with the same release regains it. Catalog versions that a later image no longer ships, but older Rooms still reference, come back only from the full-volume archive below.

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
