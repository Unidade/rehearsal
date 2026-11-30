/** Normalize the Fastify base used by internal API clients. */
export function normalizeApiBase(rawBase: string): string {
	const trimmed = rawBase.replace(/\/+$/, "");
	return trimmed.endsWith("/api") ? trimmed : `${trimmed}/api`;
}

/** Return the Fastify origin from an API base ending in `/api`. */
export function stripApiSuffix(apiBase: string): string {
	return apiBase.replace(/\/api$/, "");
}
