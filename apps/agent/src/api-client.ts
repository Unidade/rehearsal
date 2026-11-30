import {
  LiveAgentFailureReportCommandSchema,
  LiveAgentReportResultSchema,
  LiveAgentRuntimeReportCommandSchema,
  LiveAgentSessionContextSchema,
  LiveAgentTranscriptAppendCommandSchema,
  LiveAgentTranscriptAppendResultSchema,
  type LiveAgentFailureReportCommand,
  type LiveAgentRuntimeReportCommand,
  type LiveAgentTranscriptAppendCommand,
  type LiveAgentSessionContext,
  type LiveAgentTranscriptAppendResult,
} from '@rehearsal/shared/contracts/live-agent';
import type { z } from 'zod';
import { REHEARSAL_API_URL } from './environment.ts';

/**
 * The Agent's whole conversation with the Rehearsal API.
 *
 * Every call is authenticated with the Live Agent Session Token from the job
 * dispatch metadata. None names a Rehearsal, a Room, or a Student: the
 * token resolves all three server-side, so the Agent has no way to write into a
 * transcript other than the one its job was dispatched for.
 */

/** Persisting a turn must not hang the conversation behind a stalled API. */
const REQUEST_TIMEOUT_MS = 10_000;

class LiveAgentApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'LiveAgentApiError';
    this.status = status;
  }
}

/** A revoked or expired Session Token: Stop has already happened server-side. */
export function isLiveAgentSessionRevoked(error: unknown) {
  return error instanceof LiveAgentApiError && error.status === 401;
}

async function requestLiveAgentApi<T>(
  liveAgentSessionToken: string,
  path: string,
  schema: z.ZodType<T>,
  init?: { method: 'GET' | 'POST'; body?: unknown },
): Promise<T> {
  const response = await fetch(`${REHEARSAL_API_URL}/api/live-agent${path}`, {
    method: init?.method ?? 'GET',
    headers: {
      Authorization: `Bearer ${liveAgentSessionToken}`,
      ...(init?.body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(init?.body === undefined ? {} : { body: JSON.stringify(init.body) }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  if (!response.ok) {
    throw new LiveAgentApiError(response.status, `${init?.method ?? 'GET'} ${path} failed: ${response.status}`);
  }
  return schema.parse(await response.json());
}

export function readLiveAgentSessionContext(liveAgentSessionToken: string) {
  return requestLiveAgentApi<LiveAgentSessionContext>(
    liveAgentSessionToken,
    '/session',
    LiveAgentSessionContextSchema,
  );
}

/**
 * Append one completed turn to the stored transcript.
 *
 * Called per turn rather than once at the end: the stored `messages` rows are
 * the Rehearsal's Evidence, and a transcript uploaded only on a clean shutdown
 * is lost whenever the worker is killed or the network drops. The response
 * carries the authoritative `interactionOpen`, which is how the Agent learns
 * the conversation phase closed while it was speaking.
 */
export function appendLiveAgentTranscriptMessage(
  liveAgentSessionToken: string,
  turn: LiveAgentTranscriptAppendCommand,
) {
  return requestLiveAgentApi<LiveAgentTranscriptAppendResult>(
    liveAgentSessionToken,
    '/session/messages',
    LiveAgentTranscriptAppendResultSchema,
    { method: 'POST', body: LiveAgentTranscriptAppendCommandSchema.parse(turn) },
  );
}

/** Names the package versions this attempt runs with; the API keeps the first report. */
export function reportLiveAgentRuntime(liveAgentSessionToken: string, report: LiveAgentRuntimeReportCommand) {
  return requestLiveAgentApi(
    liveAgentSessionToken,
    '/session/runtime',
    LiveAgentReportResultSchema,
    { method: 'POST', body: LiveAgentRuntimeReportCommandSchema.parse(report) },
  );
}

/**
 * Records the attempt's terminal failure. The API then ends the attempt and
 * revokes this token, so it is the Agent's last call.
 */
export function reportLiveAgentFailure(liveAgentSessionToken: string, failure: LiveAgentFailureReportCommand) {
  return requestLiveAgentApi(
    liveAgentSessionToken,
    '/session/failure',
    LiveAgentReportResultSchema,
    { method: 'POST', body: LiveAgentFailureReportCommandSchema.parse(failure) },
  );
}
