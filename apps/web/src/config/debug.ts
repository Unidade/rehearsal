import { getClientEnv } from "./env";

/**
 * The mocked conversation is a development tool: production builds fold this
 * to `false` so the mock audio driver is tree-shaken from the bundle.
 */
export const isDebugAIModeClient = (): boolean => {
	if (!import.meta.env.DEV) return false;
	return getClientEnv().VITE_DEBUG_AI_MODE === true;
};
