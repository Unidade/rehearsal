# API scripts

## Avatar viseme transfer

Avatar conversion and inspection commands are documented in
[Avatar viseme transfer](../../../docs/research/avatar-viseme-transfer/README.md).

## User provisioning CLI

Run these commands from the repository root. The CLI creates a credential-backed
account, or updates the existing account with the same normalized email.

Create an Instructor:

```sh
pnpm --filter @rehearsal/api user:provision --role instructor \
  --name "Instructor Name" \
  --email "instructor@example.com" \
  --password "replace-with-a-secure-password"
```

Create a regular Student:

```sh
pnpm --filter @rehearsal/api user:provision --role student \
  --name "Student Name" \
  --email "student@example.com" \
  --password "replace-with-a-secure-password"
```

The command runs through dotenvx and uses the configured `DATABASE_PATH`. Avoid real
passwords in shared shell history; the same values can be supplied through the
documented `INSTRUCTOR_*` or `STUDENT_*` environment variables.

## Development Rehearsal reset

Replaces one Student's disposable Rehearsal with a new Ready Rehearsal and a
new identity. The old aggregate is deleted by cascade, including messages,
activity answers, assessments, review, journal and ended live sessions. It exists for local
testing only: it refuses to run unless the caller sets `NODE_ENV=development`,
requires the Student's email and the Rehearsal id, and refuses while the
Rehearsal still has an open live session or its Room is unavailable. The command
prints the new Rehearsal id; the previous id cannot be resumed.

```sh
NODE_ENV=development pnpm --filter @rehearsal/api rehearsal:reset \
  --student-email "student@example.com" \
  --rehearsal "<rehearsal-id>"
```

## Database backup and restore

`backup-database.ts` writes a verified snapshot and, with Turso configured, a
verified off-site copy; `restore-database.ts` rebuilds a backup into a new file
and checks that this image can run on it. Production runs them through the
`backup` Compose service; see
[database backups](../../../docs/deployment.md#database-backups). Locally they
use `DATABASE_PATH` and `REHEARSAL_BACKUP_DIRECTORY` from `apps/api/.env`:

```sh
pnpm --filter @rehearsal/api db:backup
pnpm --filter @rehearsal/api db:restore --list
pnpm --filter @rehearsal/api db:restore --snapshot data/backups/<name>.sqlite --output data/backups/restored.sqlite
pnpm --filter @rehearsal/api db:backup:measure --size-mb 200
```

The measurement builds a synthetic database in a temporary directory and
compares write latency before and during a backup run.
