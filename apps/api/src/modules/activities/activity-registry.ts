import {
  ACTIVITY_TYPE,
  FEEDBACK_SOURCE,
  FreeTextAnswerSchema,
  FreeTextConfigurationSchema,
  SUBMISSION_JUDGMENT,
  SingleChoiceConfigurationSchema,
  SingleChoiceAnswerSchema,
  type ActivityAnswer,
  type ActivityConfiguration,
  type ActivityResponseFeedback,
} from '@rehearsal/shared'
import { Result, TaggedError } from 'better-result'
import type { z } from 'zod'

export type ActivityType = (typeof ACTIVITY_TYPE)[keyof typeof ACTIVITY_TYPE]
export type ActivityResolution = {
  feedback: ActivityResponseFeedback | null
}

export const ACTIVITY_ERROR_NAME = {
  ANSWER_INVALID: 'ActivityAnswerInvalidError',
} as const

/** An answer that is well-formed but names something the Activity does not offer. */
export class ActivityAnswerInvalidError extends TaggedError(ACTIVITY_ERROR_NAME.ANSWER_INVALID)<{
  message: string
}> {}

type Handler<C, A extends ActivityAnswer> = {
  configurationSchema: z.ZodType<C>
  answerSchema: z.ZodType<A>
  resolve: (configuration: C, answer: A) => Result<ActivityResolution, ActivityAnswerInvalidError>
}

type RegisteredHandler = {
  preparePersistence: (input: ActivityConfiguration) => ActivityConfiguration
  resolve: (
    configuration: ActivityConfiguration,
    answer: ActivityAnswer,
  ) => Result<{ answer: ActivityAnswer; resolution: ActivityResolution }, ActivityAnswerInvalidError>
}

function defineHandler<C extends ActivityConfiguration, A extends ActivityAnswer>(handler: Handler<C, A>): RegisteredHandler {
  return {
    preparePersistence: (input) => handler.configurationSchema.parse(input),
    resolve: (configuration, answer) => {
      const parsedConfiguration = handler.configurationSchema.parse(configuration)
      const parsedAnswer = handler.answerSchema.parse(answer)
      return handler.resolve(parsedConfiguration, parsedAnswer)
        .map((resolution) => ({ answer: parsedAnswer, resolution }))
    },
  }
}

// free_text is always instructor-graded: activityResponses start without feedback.
const freeTextHandler = defineHandler({
  configurationSchema: FreeTextConfigurationSchema,
  answerSchema: FreeTextAnswerSchema,
  resolve: () => Result.ok({ feedback: null }),
})

// single_choice is always auto-graded against the authored correct option.
const singleChoiceHandler = defineHandler({
  configurationSchema: SingleChoiceConfigurationSchema,
  answerSchema: SingleChoiceAnswerSchema,
  resolve: (configuration, answer) => {
    if (!configuration.options.some((option) => option.id === answer.optionId)) {
      return Result.err(new ActivityAnswerInvalidError({ message: 'selected option is not part of this activity' }))
    }
    const correct = answer.optionId === configuration.correctOptionId
    const message = correct ? configuration.feedback?.correct : configuration.feedback?.incorrect
    const feedback: ActivityResponseFeedback = {
      judgment: correct ? SUBMISSION_JUDGMENT.CORRECT : SUBMISSION_JUDGMENT.INCORRECT,
      source: FEEDBACK_SOURCE.AUTO,
    }
    if (message) feedback.message = message
    return Result.ok({ feedback })
  },
})

export const activityRegistry = {
  [ACTIVITY_TYPE.FREE_TEXT]: freeTextHandler,
  [ACTIVITY_TYPE.SINGLE_CHOICE]: singleChoiceHandler,
} satisfies Record<ActivityType, RegisteredHandler>

export function activityHandler(type: ActivityType) {
  return activityRegistry[type]
}
