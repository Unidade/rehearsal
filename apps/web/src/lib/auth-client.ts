import { createAuthClient } from "better-auth/react";

/**
 * Better Auth on the page's own origin: Fastify serves both the SPA and
 * `/api/auth`, and in development the Vite proxy forwards it there.
 */
export const authClient = createAuthClient({
	baseURL: window.location.origin,
	basePath: "/api/auth",
});
