# Routes

This folder is an autoload root containing only Fastify route plugins. Every
supported source file below it must default-export a callable plugin.

- `api/index.ts` is the composition root: it registers one route plugin per
  domain module plus `/api/health`.

Endpoints themselves live with the entity they act on, in
`src/modules/<entity>/<entity>.routes.ts`. See `src/modules/README.md`.
Shared HTTP composition that is not a Fastify plugin lives in `src/transport`,
outside every autoload root.
