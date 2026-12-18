# Fastify security checks for the internal pilot

The pilot uses provisioned Student accounts and one API process behind Caddy.

## Session checks

The [authentication hook](../apps/api/src/plugins/app/authentication.ts) counts
requests with missing or invalid sessions before it returns 401. The limit
defaults to 60 per minute for each client IP. IPv6 addresses in the same /64
share the count. After a client reaches the limit, further requests without a
valid session receive 429 with `Retry-After` and a JSON `message`.

Each request still checks the session before it can count against this limit.
Measure peak classroom traffic if session checks cause load. Signed-in
Students have independent quotas even when they share a network address.
See the [transport guide](../apps/api/src/transport/README.md) for details.

The [rate limit tests](../apps/api/test/plugins/http-rate-limit.test.ts)
use the full application to check missing and invalid sessions, shared and
independent counters, expiry of the one-minute window, and address resolution
with direct access and one trusted proxy hop.

## Event streams

The [stream tests](../apps/api/test/modules/rehearsal-live-stream.test.ts)
check two open tabs, disconnect, reconnect with a saved event ID, sign-out
and API shutdown. Repeat the checks through Caddy on the pilot stack.
Confirm a closed stream leaves the registry and stops polling. Confirm the
other tab still receives updates and that reconnecting replays missed events.

Each open stream polls the journal at one-second intervals. Measure active
streams and database reads before selecting a connection limit.

## Deployment checks

| Control | Guidance and expected result |
| --- | --- |
| Client address | Keep [Caddy](../deploy/Caddyfile) as the only public HTTP reverse proxy. Keep port 3001 private in [production Compose](../deploy/compose.production.yaml). Fastify trusts one hop in this layout. The setting counts hops and does not identify Caddy. Check network access again if the layout changes. |
| Sign-in | Keep [Better Auth](../apps/api/src/auth/auth.ts) responsible for sign-in. Public sign-up stays disabled. Test a class signing in from one address against the current 30 attempts per minute per address and sign-in path. Include retries. Record any 429 responses before changing the limit. |
| Health | Each [health check](../apps/api/src/shared/http/health.ts) queries SQLite. Keep the endpoint available to the [container check](../compose.rehearsal.yaml) and the [external deployment check](../scripts/check-deployment.mjs). Both must pass. If traffic becomes a problem, limit external probes separately. |
| Worker access | Check that Caddy returns 404 for public requests to `/api/live-agent/*`. Internal worker requests still require a valid token. |

Run `pnpm verify` for repository checks. Use the [deployment guide](deployment.md)
to run `pnpm compose:production:check` with the pilot configuration and
`pnpm deploy:check` against the running stack.
