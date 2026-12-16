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

`http-rate-limit.ts` owns the request quotas: the global `@fastify/rate-limit`
options the `/api` route plugin registers, the per-route policies for
provider-backed commands, and the exemption for health, event-stream and
Agent routes. A quota counts by actor when the authentication hook resolved
one, else by client address. Its refusal is an `HttpError` (429), so it goes
through the application error handler and the `{ message }` body like any
other guard, with `Retry-After` set by the plugin. `http-security-headers.ts`
owns the Content-Security-Policy and Permissions-Policy registered in `app.ts`.

Transport may depend on domain modules; domain behavior must not depend on
transport. The `<entity>.http.ts` mappers import only the `DomainHttpError`
type from here.
