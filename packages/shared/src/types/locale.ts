import { z } from "zod";

export const UI_LOCALE = {
	ENGLISH: "en",
	BRAZILIAN_PORTUGUESE: "pt-BR",
} as const;

export const UiLocaleSchema = z.enum([
	UI_LOCALE.ENGLISH,
	UI_LOCALE.BRAZILIAN_PORTUGUESE,
]);

export type UiLocale = z.infer<typeof UiLocaleSchema>;

/**
 * The single fallback used whenever a locale is absent or unrecognised. Every
 * layer (session parsing, route context, provider) defers to this constant so
 * the server-rendered `<html lang>` can never disagree with the rendered copy.
 */
export const DEFAULT_UI_LOCALE: UiLocale = UI_LOCALE.BRAZILIAN_PORTUGUESE;

export function parseUiLocale(value: unknown): UiLocale {
	return UiLocaleSchema.safeParse(value).data ?? DEFAULT_UI_LOCALE;
}
