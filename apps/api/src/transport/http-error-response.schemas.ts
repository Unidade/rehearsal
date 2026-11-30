import { HttpErrorMessageResponseSchema } from '@rehearsal/shared/contracts/http-error'
import { z } from 'zod'

/**
 * Response schemas for every failure status a route can answer with: the
 * coded failures of the domains it calls, and the uncoded message every guard,
 * validation, and unexpected fault produces. Serializing an error through them
 * keeps undeclared codes and detail fields from ever reaching the browser.
 */
export function describeHttpErrorResponses(...domainHttpErrorResponseSchemas: z.ZodType[]) {
  const httpErrorResponseSchema = z.union([...domainHttpErrorResponseSchemas, HttpErrorMessageResponseSchema])
  return { '4xx': httpErrorResponseSchema, '5xx': httpErrorResponseSchema } as const
}
