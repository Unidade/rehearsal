# Fastify security review for the internal pilot

The pilot has a small group of Students with provisioned accounts and one API process. Fix the count of rejected requests first. Keep the current deployment. This report proposes work for a separate implementation PR. It does not change runtime behavior or propose AI usage policies.

This review covers the repository configuration and test code. It does not verify the running deployment, dependency security, or traffic capacity.

## 1. Count requests with no valid session

**Finding.** The [authentication hook](../apps/api/src/plugins/app/authentication.ts) returns 401 before the [API rate limiter](../apps/api/src/routes/api/index.ts) can count a request with no valid session. Fastify runs [route hooks last in their category](https://fastify.dev/docs/latest/Reference/Hooks/). The anonymous limit of 60 requests per minute therefore has no effect on these requests. Access control still denies access.

The [anonymous limit test](../apps/api/test/plugins/http-rate-limit.test.ts) uses a separate Fastify instance and a probe route. It checks IP grouping without the session hook.

**Proposed change.** Add a test with the full application first. Then use the existing rate limit plugin to create one shared limiter for requests that fail the session check.

1. In [the rate limit module](../apps/api/src/transport/http-rate-limit.ts), reuse the anonymous limit, one-minute window, bounded store, normalized client IP and 429 error format. Create the limiter once when the server starts.
2. Make the limiter available to the authentication plugin. If registration must move to a parent scope, disable automatic global limits there. Keep the existing route limits scoped to the API. Check that each request uses only its intended counter.
3. In the missing or invalid session branch, check the counter before returning 401. When the limit is exceeded, return 429 with `Retry-After` and a JSON `message`. End the request there. Keep role errors at 403.
4. Keep the signed-in limit of 120 requests per minute per user. Do not apply the 60-request limit to a whole classroom that shares one IP address.

**Trade-off.** This change limits repeated 401 responses. Each request still calls the session check. If session checks cause load, measure peak classroom traffic before adding a separate IP limit before authentication.

**Acceptance tests.** Use `buildRateLimitedTestServer` in the existing test file. Set `API_RATE_LIMIT_ANONYMOUS_PER_MINUTE` to 2. Use `GET /api/student/rehearsals` for each case.

| Test | Expected result |
| --- | --- |
| Send three requests from one IP with no session, an invalid session, then no session | 401, 401, 429. Check the retry header and JSON body with the existing assertion. |
| Use a second IP during the same window | The first request without a session returns 401. |
| Use two valid Student sessions from the first IP after the 429 | Both return 200. Each Student retains an independent limit. |
| Advance the test clock past the window | The next request without a session returns 401. |
| Repeat the address tests with direct access and with one trusted proxy | Only the trusted deployment uses the forwarded client IP. IPv6 addresses in the same /64 share the count. |

## 2. Check event stream cleanup before adding limits

Each [open event stream](../apps/api/src/modules/rehearsals/rehearsal-live-stream.ts) schedules its own poll at a one-second interval. The registry has no explicit connection limit. The [route](../apps/api/src/modules/rehearsals/rehearsal.routes.ts) checks access before it opens the stream and checks the session again while it is open.

Keep the stream exempt from the ordinary request limit. Test two tabs, a reconnect, logout and server shutdown. Check that closed streams leave the registry and stop polling. Confirm that the remaining tab receives missed events after a reconnect. If cleanup fails, fix the close path in the registry and stream implementation. Measure the number of active streams and database reads before selecting a connection limit.

## 3. Keep one reverse proxy and verify the deployment

| Control | Guidance and expected result |
| --- | --- |
| Client address | Keep [Caddy](../deploy/Caddyfile) as the only public HTTP reverse proxy. Keep port 3001 private in [production Compose](../deploy/compose.production.yaml). Fastify trusts one hop in this layout. The setting counts hops and does not identify Caddy. Check network access again if the layout changes. |
| Sign-in | Keep [Better Auth](../apps/api/src/auth/auth.ts) responsible for sign-in. Public sign-up stays disabled. Test a class signing in from one address against the current 30 attempts per minute per address and sign-in path. Include retries. Record any 429 responses before changing the limit. |
| Health | Each [health check](../apps/api/src/shared/http/health.ts) queries SQLite. Keep the endpoint available to the [container check](../compose.rehearsal.yaml) and the [external deployment check](../scripts/check-deployment.mjs). Both must pass. If traffic becomes a problem, limit external probes separately. |
| Worker access | Check that Caddy returns 404 for public requests to `/api/live-agent/*`. Internal worker requests still require a valid token. |

## Implementation checks

Run `pnpm verify` after the code change. Follow the [deployment guide](deployment.md) to run `pnpm compose:production:check` and `pnpm deploy:check` against the pilot stack. Record the test results and any checks that could not run in the implementation PR. Update the [transport guide](../apps/api/src/transport/README.md) to describe where each counter runs.
