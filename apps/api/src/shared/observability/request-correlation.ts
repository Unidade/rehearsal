import { z } from 'zod'
import { randomUUID } from 'node:crypto'
import type { IncomingMessage } from 'node:http'

/** Header a proxy or client may send to carry its own correlation id, echoed back on every response. */
export const REQUEST_CORRELATION_HEADER = 'x-request-id'

// Accept UUIDs only. Arbitrary header strings can contain credentials or names.
const REQUEST_UUID = z.uuidv4()

export function resolveRequestCorrelationId(
  request: Pick<IncomingMessage, 'headers'>,
): string {
  return (
    REQUEST_UUID.safeParse(request.headers[REQUEST_CORRELATION_HEADER]).data ??
    randomUUID()
  )
}
