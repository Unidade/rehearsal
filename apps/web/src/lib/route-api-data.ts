import { redirect } from "@tanstack/react-router";
import {
	isRehearsalApiUnauthenticatedFailure,
	type RehearsalApiResult,
	requireRehearsalApiData,
} from "@/lib/api-client";

/**
 * A loader's data, or the navigation it must take instead. A session that
 * expired between navigations sends the user to sign in and back; any other
 * failure throws to the route's error screen.
 */
export function requireRouteRehearsalApiData<Data>(
	result: RehearsalApiResult<Data>,
	locationHref: string,
): Data {
	if (!result.ok && isRehearsalApiUnauthenticatedFailure(result.failure)) {
		throw redirect({
			to: "/login",
			search: { redirect: locationHref },
			replace: true,
		});
	}
	return requireRehearsalApiData(result);
}
