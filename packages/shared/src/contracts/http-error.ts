import { z } from "zod";
import { JsonObjectSchema } from "../types/common.js";

/**
 * The body of every failure that carries no domain code: request validation,
 * role and session guards, missing resources, and unexpected server faults.
 * The browser may display its message but never branches on it.
 */
export const HttpErrorMessageResponseSchema = z.object({ message: z.string() }).strict();
export type HttpErrorMessageResponse = z.infer<typeof HttpErrorMessageResponseSchema>;

/**
 * Any failure body the API may send, before a caller narrows it with the
 * owning domain's error schema. `code` and `details` are present only on the
 * failures a domain declares in its contract.
 */
export const HttpErrorResponseSchema = z.object({
	message: z.string(),
	code: z.string().optional(),
	details: JsonObjectSchema.optional(),
});
export type HttpErrorResponse = z.infer<typeof HttpErrorResponseSchema>;

/**
 * One coded failure of a domain: its stable code, a displayable message, and
 * exactly the structured details the browser may act on. Both levels are
 * strict, so a server that leaks an undeclared field fails serialization
 * instead of publishing it.
 */
export function defineDomainHttpErrorResponseSchema<
	DomainHttpErrorCode extends string,
	DomainHttpErrorDetailFields extends z.ZodRawShape,
>(code: DomainHttpErrorCode, detailFields: DomainHttpErrorDetailFields) {
	return z
		.object({
			code: z.literal(code),
			message: z.string(),
			details: z.object(detailFields).strict(),
		})
		.strict();
}
