import {
	DEFAULT_UI_LOCALE,
	UiLocaleSchema,
	UserRoleSchema,
} from "@rehearsal/shared";
import { z } from "zod";
import { type RehearsalApiResult, requestRehearsalApi } from "@/lib/api-client";

/**
 * The session payload as Better Auth serves it, or `null` when signed out.
 * `name` and `email` are NOT NULL columns and every account carries a
 * Rehearsal role, so an actor that parses is complete.
 */
const RehearsalSessionSchema = z
	.object({
		user: z.object({
			id: z.string().min(1),
			role: UserRoleSchema,
			email: z.string().min(1),
			name: z.string().min(1),
			// Sessions minted before the `locale` column existed omit the field,
			// so anything that parses carries a real locale.
			locale: UiLocaleSchema.default(DEFAULT_UI_LOCALE),
		}),
	})
	.nullable();

export type RehearsalSessionActor = {
	userId: string;
	role: z.infer<typeof UserRoleSchema>;
	email: string;
	name: string;
	locale: z.infer<typeof UiLocaleSchema>;
};

/** The signed-in actor, or null when there is no valid session. */
export async function getRehearsalSessionActor(
	signal?: AbortSignal,
): Promise<RehearsalApiResult<RehearsalSessionActor | null>> {
	const result = await requestRehearsalApi({
		path: "/api/auth/get-session",
		responseSchema: RehearsalSessionSchema,
		signal,
	});
	if (!result.ok) return result;
	if (!result.data) return { ok: true, data: null };
	const { id, role, email, name, locale } = result.data.user;
	return { ok: true, data: { userId: id, role, email, name, locale } };
}
