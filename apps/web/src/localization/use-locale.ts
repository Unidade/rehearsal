import type { UiLocale } from "@rehearsal/shared";
import { rootRouteId, useRouteContext } from "@tanstack/react-router";

/**
 * The active UI locale, read straight from the root route's context.
 *
 * The root route resolves the actor once per navigation and puts the locale in
 * context, which is also what renders `<html lang>`. Reading it here — rather
 * than mirroring it into React state — means there is exactly one source of
 * truth: a `router.invalidate()` after the user changes their language
 * re-runs the root lookup and every consumer follows in the same commit.
 */
export function useUiLocale(): UiLocale {
	return useRouteContext({
		from: rootRouteId,
		select: (context) => context.locale,
	});
}

export function usePageTranslations<
	T extends Record<UiLocale, Record<string, string>>,
>(dictionary: T): T[UiLocale] {
	const locale = useUiLocale();
	return dictionary[locale];
}
