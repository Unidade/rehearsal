# Plugins

`app/` is an autoload root. Every supported source file below it must
default-export a Fastify plugin function; helpers and configuration objects
belong outside this tree. It registers Rehearsal infrastructure, decorators,
and shared hooks, including `web-client.ts`, which serves the web SPA and owns
the application's 404 handler.

`app.ts` registers third-party integrations it needs directly, loads `app/`,
then loads routes. Use
[`fastify-plugin`](https://github.com/fastify/fastify-plugin) only when a
decorator or hook intentionally needs to cross an encapsulation boundary.

Check out:

- [The hitchhiker's guide to plugins](https://fastify.dev/docs/latest/Guides/Plugins-Guide/)
- [Fastify decorators](https://fastify.dev/docs/latest/Reference/Decorators/)
- [Fastify lifecycle](https://fastify.dev/docs/latest/Reference/Lifecycle/)
