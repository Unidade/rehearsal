# Modules

One folder per domain entity, named after the entity. A folder owns everything
about that entity — including its HTTP endpoints. No folder is named after a
technical layer (`lifecycle-http`, `messages-and-more`), and no module collects
endpoints belonging to several entities.

| Folder | Owns |
| --- | --- |
| `rooms` | The Room aggregate: its lifecycle states and transitions, publication, due-date extension, archival, deletion. |
| `rehearsals` | The Rehearsal aggregate: entry, clock, lifecycle, finalization, live events, and Instructor review of a finished Rehearsal. |
| `conversations` | The Student ↔ Stakeholder conversation: stored Messages and Fastify typed language-model replies. Live voice sessions belong to `live-agent`. |
| `live-agent` | Spoken Rehearsal orchestration: pipeline seed definitions, durable voice attempts, the LiveKit room gateway, worker context, transcript commands, and Instructor voice previews. |
| `activity-responses` | A Student's answer to an Activity, its automatic grading, and Instructor feedback on it. |
| `activities` | Room-owned Activity definitions, options, grading rules and answer validation. |
| `scenarios` | Authoring a Room's Scenario: Stakeholder, Activities, schedule, duplication. |
| `stakeholder-prompts` | AI-assisted authoring of a Stakeholder system prompt. |
| `rehearsal-assets` | Approved, digest-addressed media and immutable avatar/background versions; stored, versioned speech profiles selected by authoring and pinned by Published Rooms. |
| `students` | A Student's own view of the work assigned to them. |
| `users` | Account provisioning. |

## File naming

| Suffix | Role |
| --- | --- |
| `<entity>.routes.ts` | Fastify plugin with this entity's endpoints. Validation, authorization, status codes — no domain rules. |
| `<entity>.service.ts` | Domain behavior and persistence orchestration. |
| `<entity>.repository.ts` | Queries and writes for this entity's tables. |
| `<entity>-lifecycle.ts` | States, transitions, clock calculations, tagged errors. Pure; no Fastify, no database. |
| `<entity>-error.ts` | Tagged errors the entity's commands return that are not lifecycle rules (a missing record, a refused entry). |
| `<entity>.http.ts` | Maps this entity's tagged errors exhaustively to HTTP status and body. |
| `<entity>.presenter.ts` | Shapes a response payload for the browser. |
| `<entity>.gateway.ts` | An external provider behind a narrow interface. |
| Shared `contracts/<entity>.ts` | Plain request/response Zod schemas and wire error codes in `@rehearsal/shared`; used by API and web. |

A domain module never imports from `src/routes`. Guards use the uncoded helper in `src/shared/http`; Result mapping and validated error replies live in `src/transport`. Domain behavior does not depend on transport.

Commands return Better Result values for expected failures and throw only for
defects. A transaction that may refuse after writing runs through
`runDatabaseResultTransaction`, which rolls an Err back like an exception. The
route hands the Result to `replyWithDomainResult`; see [transport](../transport/README.md). Start, Finalize and Activity save commit synchronized due transitions even when the command is refused. Database-only write transactions use `runDatabaseWriteTransaction`; provider calls stay outside them.

Provider clients and mutable authorization state are application-scoped. A
named Fastify application plugin constructs their adapters after configuration
and persistence are ready, then decorates the application with the module's
narrow interfaces. Provider SDK objects and process-global registries do not
belong in routes or domain functions.
