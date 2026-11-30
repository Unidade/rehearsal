# Fastify serves the SPA on one origin

Fastify serves the Vite/TanStack Router build and `/api` from one origin. The browser calls `/api` directly with its session cookie; Fastify owns authorization and the SSE stream. Deployments run `api`, `agent` and `livekit`.

Only browser document navigations outside reserved prefixes fall back to the SPA. Missing API routes, assets and chunks return JSON 404. Better Auth checks cookie-bearing auth commands against `PUBLIC_URL`; sharing an origin does not replace that check.

The API image builds the web client through a Turbo task dependency. Host development uses Vite's proxy with `PUBLIC_URL` set to the Vite origin. See [API serving rules](../../apps/api/README.md#serving-the-web-spa).
