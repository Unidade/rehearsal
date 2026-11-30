import { z } from "zod";
import { RehearsalTypedMessageClientIdSchema } from "../types/rehearsal-message.js";
import { defineDomainHttpErrorResponseSchema } from "./http-error.js";

export const REHEARSAL_MESSAGE_HTTP_ERROR_CODE = {
  IDENTITY_CONFLICT: "REHEARSAL_MESSAGE_IDENTITY_CONFLICT",
} as const;
export const RehearsalMessageHttpErrorResponseSchema =
  defineDomainHttpErrorResponseSchema(
    REHEARSAL_MESSAGE_HTTP_ERROR_CODE.IDENTITY_CONFLICT,
    { rehearsalId: z.string() },
  );
export type RehearsalMessageHttpErrorResponse = z.infer<
  typeof RehearsalMessageHttpErrorResponseSchema
>;

export const TypedStakeholderTurnCommandSchema = z.strictObject({
  message: z.string().trim().min(1).max(10_000),
  /** Resending the same id never stores the Student's message twice. */
  clientMessageId: RehearsalTypedMessageClientIdSchema,
});
export type TypedStakeholderTurnCommand = z.infer<
  typeof TypedStakeholderTurnCommandSchema
>;

export const TypedStakeholderTurnResultSchema = z.object({
  id: z.string().min(1),
  content: z.string().min(1),
  createdAt: z.string().datetime(),
});
export type TypedStakeholderTurnResult = z.infer<
  typeof TypedStakeholderTurnResultSchema
>;
