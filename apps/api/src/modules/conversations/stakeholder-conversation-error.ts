import { TaggedError } from 'better-result'

export const STAKEHOLDER_CONVERSATION_ERROR_NAME = {
  MODEL_NOT_CONFIGURED: 'StakeholderModelNotConfiguredError',
  REPLY_EMPTY: 'StakeholderReplyEmptyError',
  REPLY_GENERATION_FAILED: 'StakeholderReplyGenerationFailedError',
  MESSAGE_IDENTITY_CONFLICT: 'RehearsalMessageIdentityConflictError',
} as const

/** The deployment has no language-model credential to answer a typed turn with. */
export class StakeholderModelNotConfiguredError extends TaggedError(
  STAKEHOLDER_CONVERSATION_ERROR_NAME.MODEL_NOT_CONFIGURED,
) {}

/** The model finished without producing any text for the Stakeholder to say. */
export class StakeholderReplyEmptyError extends TaggedError(
  STAKEHOLDER_CONVERSATION_ERROR_NAME.REPLY_EMPTY,
)<{
  rehearsalId: string
}> {}

/**
 * The provider refused or broke off the reply: an outage, a rejected key, a
 * rate limit, or a stream that failed after its first tokens. Nothing of the
 * reply is persisted, so a partial answer is never stored as a complete turn.
 */
export class StakeholderReplyGenerationFailedError extends TaggedError(
  STAKEHOLDER_CONVERSATION_ERROR_NAME.REPLY_GENERATION_FAILED,
)<{
  cause: unknown
}> {}

export class RehearsalMessageIdentityConflictError extends TaggedError(
  STAKEHOLDER_CONVERSATION_ERROR_NAME.MESSAGE_IDENTITY_CONFLICT,
)<{ rehearsalId: string }> {}
