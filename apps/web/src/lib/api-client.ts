import { StatusCodes } from "http-status-codes";
import {
	type HttpErrorResponse,
	HttpErrorResponseSchema,
} from "@rehearsal/shared/contracts/http-error";
import type { z } from "zod";

/**
 * The browser's only transport to Fastify. It calls the page's own origin, so
 * the Better Auth session cookie travels with every request and no API origin
 * is configured anywhere in the bundle.
 *
 * It knows nothing about any domain. Each operation in `src/api/<domain>.ts`
 * names one endpoint, its request, and the shared schema its response must
 * satisfy; this module turns the exchange into a result value.
 *
 * Expected outcomes are values, never thrown errors:
 * - `http`: the API answered with a failure status, carrying its body when it
 *   matches the shared failure shape. A caller that must branch on a coded
 *   failure narrows it with `narrowRehearsalApiDomainFailure`.
 * - `network`: no answer arrived. For a mutation the outcome is unknown, so it
 *   is never retried here; the caller reports it and reloads the snapshot.
 * - `invalid-response`: an answer arrived that breaks the shared contract.
 *
 * Aborting is the caller's own decision, so an aborted request rejects with
 * the AbortSignal's reason instead of becoming a failure to display.
 */

export const REHEARSAL_API_FAILURE_KIND = {
	HTTP: "http",
	NETWORK: "network",
	INVALID_RESPONSE: "invalid-response",
} as const;

export type RehearsalApiFailure =
	| {
			kind: typeof REHEARSAL_API_FAILURE_KIND.HTTP;
			status: number;
			/** The failure body, or null when the API sent no recognizable one. */
			httpErrorResponse: HttpErrorResponse | null;
			message: string;
	  }
	| {
			kind: typeof REHEARSAL_API_FAILURE_KIND.NETWORK;
			message: string;
	  }
	| {
			kind: typeof REHEARSAL_API_FAILURE_KIND.INVALID_RESPONSE;
			status: number;
			message: string;
	  };

export type RehearsalApiResult<Data> =
	| { ok: true; data: Data }
	| { ok: false; failure: RehearsalApiFailure };

export const REHEARSAL_API_NETWORK_FAILURE_MESSAGE =
	"Não foi possível falar com o servidor. Verifique sua conexão e tente novamente.";
const REHEARSAL_API_INVALID_RESPONSE_MESSAGE =
	"O servidor respondeu em um formato inesperado.";
export const REHEARSAL_API_RATE_LIMITED_MESSAGE =
	"Muitas solicitações em pouco tempo. Aguarde um instante e tente novamente.";

/**
 * What a request sends and expects back. `responseSchema: null` declares an
 * endpoint that answers without a body; any other schema requires one.
 */
type RehearsalApiRequest<Data> = {
	method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
	path: `/api/${string}`;
	/** Serialized as JSON. Omitted for bodyless commands, which then send no Content-Type. */
	body?: unknown;
	responseSchema: z.ZodType<Data> | null;
	signal?: AbortSignal;
};

type RehearsalApiExchange = Pick<
	RehearsalApiRequest<unknown>,
	"method" | "path" | "body" | "signal"
>;

const REHEARSAL_API_NETWORK_FAILURE: RehearsalApiFailure = {
	kind: REHEARSAL_API_FAILURE_KIND.NETWORK,
	message: REHEARSAL_API_NETWORK_FAILURE_MESSAGE,
};

/** Sends one request; an unanswered request is a network failure, never a throw. */
async function sendRehearsalApiRequest(
	request: RehearsalApiExchange,
	accept: string,
): Promise<RehearsalApiResult<Response>> {
	const hasBody = request.body !== undefined;
	const headers = new Headers({ Accept: accept });
	// Fastify rejects `application/json` with an empty body
	// (FST_ERR_CTP_EMPTY_JSON_BODY), so the header follows the body.
	if (hasBody) headers.set("Content-Type", "application/json");

	try {
		const response = await fetch(request.path, {
			method: request.method ?? "GET",
			headers,
			body: hasBody ? JSON.stringify(request.body) : undefined,
			credentials: "same-origin",
			signal: request.signal,
		});
		return { ok: true, data: response };
	} catch (error) {
		if (request.signal?.aborted) throw request.signal.reason ?? error;
		return { ok: false, failure: REHEARSAL_API_NETWORK_FAILURE };
	}
}

/**
 * Failure bodies are JSON whatever the success body is. A throttled request
 * keeps its body for callers but reads in Portuguese, since screens show the
 * message as is.
 */
export function readRehearsalApiHttpFailure(
	response: Response,
	text: string,
): RehearsalApiFailure {
	const httpErrorResponse = HttpErrorResponseSchema.safeParse(
		parseRehearsalApiJsonText(text),
	);
	return {
		kind: REHEARSAL_API_FAILURE_KIND.HTTP,
		status: response.status,
		httpErrorResponse: httpErrorResponse.success
			? httpErrorResponse.data
			: null,
		message:
			response.status === StatusCodes.TOO_MANY_REQUESTS
				? REHEARSAL_API_RATE_LIMITED_MESSAGE
				: httpErrorResponse.success
					? httpErrorResponse.data.message
					: `Request failed with status ${response.status}.`,
	};
}

export async function requestRehearsalApi<Data>(
	request: RehearsalApiRequest<Data>,
): Promise<RehearsalApiResult<Data>> {
	const sent = await sendRehearsalApiRequest(request, "application/json");
	if (!sent.ok) return sent;
	const response = sent.data;

	let text: string;
	try {
		text = await response.text();
	} catch (error) {
		if (request.signal?.aborted) throw request.signal.reason ?? error;
		return { ok: false, failure: REHEARSAL_API_NETWORK_FAILURE };
	}

	if (!response.ok) {
		return { ok: false, failure: readRehearsalApiHttpFailure(response, text) };
	}

	if (request.responseSchema === null) {
		return { ok: true, data: undefined as Data };
	}

	const parsed = request.responseSchema.safeParse(
		parseRehearsalApiJsonText(text),
	);
	if (!parsed.success) {
		console.error(
			`[Rehearsal API] ${request.path} answered outside its contract`,
			parsed.error,
		);
		return {
			ok: false,
			failure: {
				kind: REHEARSAL_API_FAILURE_KIND.INVALID_RESPONSE,
				status: response.status,
				message: REHEARSAL_API_INVALID_RESPONSE_MESSAGE,
			},
		};
	}
	return { ok: true, data: parsed.data };
}

/**
 * For an endpoint whose success is media rather than JSON, such as synthesized
 * speech. A success must carry the declared media type; failures are read
 * exactly as `requestRehearsalApi` reads them.
 */
export async function requestRehearsalApiMedia(
	request: RehearsalApiExchange & { mediaType: string },
): Promise<RehearsalApiResult<Blob>> {
	const sent = await sendRehearsalApiRequest(
		request,
		`${request.mediaType}, application/json`,
	);
	if (!sent.ok) return sent;
	const response = sent.data;

	try {
		if (!response.ok) {
			return {
				ok: false,
				failure: readRehearsalApiHttpFailure(response, await response.text()),
			};
		}
		const media = await response.blob();
		if (!media.type.startsWith(request.mediaType) || media.size === 0) {
			console.error(
				`[Rehearsal API] ${request.path} answered ${media.type || "no media type"} instead of ${request.mediaType}`,
			);
			return {
				ok: false,
				failure: {
					kind: REHEARSAL_API_FAILURE_KIND.INVALID_RESPONSE,
					status: response.status,
					message: REHEARSAL_API_INVALID_RESPONSE_MESSAGE,
				},
			};
		}
		return { ok: true, data: media };
	} catch (error) {
		if (request.signal?.aborted) throw request.signal.reason ?? error;
		return { ok: false, failure: REHEARSAL_API_NETWORK_FAILURE };
	}
}

/** An empty or non-JSON body parses as `undefined`, which every schema rejects. */
function parseRehearsalApiJsonText(text: string): unknown {
	if (text.length === 0) return undefined;
	try {
		return JSON.parse(text);
	} catch {
		return undefined;
	}
}

/**
 * The domain failure an HTTP failure carries, if it is one the given contract
 * declares. Returns null for every other failure, which callers display by its
 * `message` without branching on it.
 */
export function narrowRehearsalApiDomainFailure<DomainHttpErrorResponse>(
	failure: RehearsalApiFailure,
	domainHttpErrorResponseSchema: z.ZodType<DomainHttpErrorResponse>,
): DomainHttpErrorResponse | null {
	if (failure.kind !== REHEARSAL_API_FAILURE_KIND.HTTP) return null;
	const parsed = domainHttpErrorResponseSchema.safeParse(
		failure.httpErrorResponse,
	);
	return parsed.success ? parsed.data : null;
}

/** Thrown by `requireRehearsalApiData` so a route error screen or a form can show the failure. */
export class RehearsalApiRequestError extends Error {
	constructor(readonly failure: RehearsalApiFailure) {
		super(failure.message);
		this.name = "RehearsalApiRequestError";
	}
}

/**
 * For callers with no failure of their own to branch on: loaders, and forms
 * that only display what went wrong.
 */
export function requireRehearsalApiData<Data>(
	result: RehearsalApiResult<Data>,
): Data {
	if (result.ok) return result.data;
	throw new RehearsalApiRequestError(result.failure);
}

export function isRehearsalApiUnauthenticatedFailure(
	failure: RehearsalApiFailure,
): boolean {
	return (
		failure.kind === REHEARSAL_API_FAILURE_KIND.HTTP &&
		failure.status === StatusCodes.UNAUTHORIZED
	);
}
