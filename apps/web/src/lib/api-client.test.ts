import { StatusCodes } from "http-status-codes";
import { expect, test } from "vitest";
import {
	REHEARSAL_API_RATE_LIMITED_MESSAGE,
	readRehearsalApiHttpFailure,
} from "@/lib/api-client";

test("a throttled request reads as a Portuguese wait message and keeps its body", () => {
	const body = JSON.stringify({
		message: "too many requests; retry in 1 minute",
	});
	const failure = readRehearsalApiHttpFailure(
		new Response(body, { status: StatusCodes.TOO_MANY_REQUESTS }),
		body,
	);
	expect(failure).toMatchObject({
		status: StatusCodes.TOO_MANY_REQUESTS,
		message: REHEARSAL_API_RATE_LIMITED_MESSAGE,
		httpErrorResponse: { message: "too many requests; retry in 1 minute" },
	});
});

test("other failures keep the server's message", () => {
	const body = JSON.stringify({ message: "room not found" });
	const failure = readRehearsalApiHttpFailure(
		new Response(body, { status: StatusCodes.NOT_FOUND }),
		body,
	);
	expect(failure).toMatchObject({ message: "room not found" });
});
