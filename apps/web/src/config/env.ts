import { z } from "zod";

const booleanFlagSchema = z
	.enum(["true", "false"])
	.optional()
	.transform((value) => value === "true");

/**
 * The browser bundle's build-time configuration. `VITE_`-prefixed values are
 * inlined by Vite and public; the API origin is not configured because the
 * client always calls its own origin.
 */
const clientEnvSchema = z.object({
	VITE_DEBUG_AI_MODE: booleanFlagSchema,
	MODE: z.string().optional(),
	DEV: z.boolean().optional(),
	PROD: z.boolean().optional(),
});

export type ClientEnv = z.infer<typeof clientEnvSchema>;

let cachedClientEnv: ClientEnv | null = null;

export const getClientEnv = (): ClientEnv => {
	if (cachedClientEnv) {
		return cachedClientEnv;
	}

	const parsed = clientEnvSchema.safeParse(import.meta.env);
	if (!parsed.success) {
		throw new Error(`Invalid client environment: ${parsed.error.message}`);
	}

	cachedClientEnv = parsed.data;
	return cachedClientEnv;
};
