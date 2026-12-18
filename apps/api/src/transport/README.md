# Transport

This non-autoloaded folder composes HTTP concerns shared by route plugins.
Unlike `src/routes`, files here are ordinary TypeScript modules and are never
registered as Fastify plugins.

Expected domain failures are Better Result values. A domain command returns
`Result<Value, DomainError>`; it never throws an expected failure and never
knows its HTTP status. The route answers the command with one call:

```ts
return replyWithDomainResult(reply.code(StatusCodes.CREATED), await publishRoom(fastify, roomId, command))
```

`domain-error.http.ts` owns that seam. `DomainExpectedError` is the union of
every module's expected errors; `mapDomainErrorToHttp` selects the owning
module, whose `<entity>.http.ts` maps its own tagged errors exhaustively with
`error.match`. A failure the browser branches on carries the coded body its
contract declares in `@rehearsal/shared/contracts/*`; one it only displays
carries `{ message }` alone. `replyWithDomainResult` returns the success value
through the route's success schema, or sends the mapped failure — the error
status replaces whatever success status the route prepared.

`http-error-reply.ts` owns `sendValidatedHttpErrorResponse`, the only way an
error body reaches the wire, for Result failures and the application error
handler alike. It uses `reply.serialize` before `reply.send`, so a
serialization failure is caught before Fastify advances to its default error
handler. The fallback is HTTP 500 with exactly
`{ message: "Internal server error" }` and JSON content type, including when
the route's error schema is itself broken. The failure is logged server-side.

`http-error-response.schemas.ts` declares a route's `4xx`/`5xx` response
schemas from the coded failures its domains publish, plus the uncoded
`{ message }` body. Error bodies are serialized through them, so an undeclared
code or detail field fails serialization instead of reaching the browser.

The application error handler (`plugins/app/zz-error-handler.ts`) handles only
what never comes from a domain Result: route-level guards (`httpError` for a
role, session, or bearer token), request validation, Fastify client errors,
and unexpected faults. Guards on routes without response schemas still receive
their intended HTTP status and JSON body.

A streaming route maps an expected failure before it sends its headers. After
`reply.hijack()`, the only failure signal left is ending the stream, which is
logged.

Command schemas reject unknown fields through nested object inputs. Validation
returns 400 before the command writes to SQLite; response DTO roots may strip
undeclared fields according to their contract. These policies are tested through
HTTP injection in `test/routes/http-contract.test.ts`.

`http-rate-limit.ts` configures `@fastify/rate-limit` with bounded, per-process
stores and one-minute windows. Fastify registers the plugin in `app.ts` with
automatic global limits disabled.

- The authentication hook checks the browser session first. For a missing
  or invalid session, it counts the request in one shared store keyed by
  Fastify's client IP. IPv6 addresses in the same /64 share a count. By
  default, the first 60 requests in a window return 401 and later requests
  return 429. An invalid role returns 403.
- After authentication, the `/api` hook counts ordinary requests by user ID
  with a default of 120 per minute. Each provider-backed route uses its own
  policy in place of that quota. Signed-in event streams, health checks and
  Agent worker routes are exempt. Better Auth limits sign-in separately.

When a Fastify quota is exceeded, the plugin sets `Retry-After` and throws
an `HttpError` (429). The application error handler sends the JSON
`{ message }` body. `http-security-headers.ts` owns the
Content-Security-Policy and Permissions-Policy registered in `app.ts`.

Transport may depend on domain modules; domain behavior must not depend on
transport. The `<entity>.http.ts` mappers import only the `DomainHttpError`
type from here.
