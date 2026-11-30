import { z } from "zod";

export const ACTIVITY_TYPE = {
  FREE_TEXT: "free_text",
  SINGLE_CHOICE: "single_choice",
} as const;

export const ANSWER_TYPE = ACTIVITY_TYPE;

// Qualitative grading — the product does not use numeric scores.
export const SUBMISSION_JUDGMENT = {
  CORRECT: "correct",
  PARTIAL: "partial",
  INCORRECT: "incorrect",
} as const;

export const FEEDBACK_SOURCE = {
  AUTO: "auto",
  INSTRUCTOR: "instructor",
} as const;

export const ActivityResponseJudgmentSchema = z.enum([
  SUBMISSION_JUDGMENT.CORRECT,
  SUBMISSION_JUDGMENT.PARTIAL,
  SUBMISSION_JUDGMENT.INCORRECT,
]);

// free_text is graded by the instructor; the configuration only carries the prompt.
export const FreeTextConfigurationSchema = z.strictObject({
  prompt: z.string().trim().min(1),
});

export const ChoiceOptionSchema = z.strictObject({
  id: z.string().trim().min(1),
  label: z.string().trim().min(1),
});

// single_choice is always auto-graded: authoring must declare the correct option.
export const SingleChoiceConfigurationSchema = z
  .strictObject({
    prompt: z.string().trim().min(1),
    options: z.array(ChoiceOptionSchema).min(2),
    correctOptionId: z.string().trim().min(1),
    feedback: z
      .strictObject({
        correct: z.string().trim().optional(),
        incorrect: z.string().trim().optional(),
      })
      .optional(),
  })
  .superRefine((configuration, context) => {
    const ids = configuration.options.map((option) => option.id);
    if (new Set(ids).size !== ids.length) {
      context.addIssue({
        code: "custom",
        path: ["options"],
        message: "option ids must be unique",
      });
    }
    if (!ids.includes(configuration.correctOptionId)) {
      context.addIssue({
        code: "custom",
        path: ["correctOptionId"],
        message: "correct option must exist",
      });
    }
  });

export const ActivityDefinitionSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal(ACTIVITY_TYPE.FREE_TEXT),
    configuration: FreeTextConfigurationSchema,
  }),
  z.object({
    type: z.literal(ACTIVITY_TYPE.SINGLE_CHOICE),
    configuration: SingleChoiceConfigurationSchema,
  }),
]);

// Activities are required by default and may be explicitly optional.
const activityCreateBase = {
  id: z.string().min(1).optional(),
  title: z.string().trim().min(1),
  required: z.boolean().default(true),
};

export const ActivityCreateSchema = z.discriminatedUnion("type", [
  z.strictObject({
    ...activityCreateBase,
    type: z.literal(ACTIVITY_TYPE.FREE_TEXT),
    configuration: FreeTextConfigurationSchema,
  }),
  z.strictObject({
    ...activityCreateBase,
    type: z.literal(ACTIVITY_TYPE.SINGLE_CHOICE),
    configuration: SingleChoiceConfigurationSchema,
  }),
]);

export const FreeTextAnswerSchema = z.strictObject({
  type: z.literal(ANSWER_TYPE.FREE_TEXT),
  value: z.string().trim().min(1),
});

export const SingleChoiceAnswerSchema = z.strictObject({
  type: z.literal(ANSWER_TYPE.SINGLE_CHOICE),
  optionId: z.string().trim().min(1),
});

export const ActivityAnswerSchema = z.discriminatedUnion("type", [
  FreeTextAnswerSchema,
  SingleChoiceAnswerSchema,
]);

const activityBase = {
  id: z.string(),
  roomId: z.string().optional(),
  title: z.string(),
  position: z.number().optional(),
  required: z.boolean(),
};

export const ActivitySchema = z.discriminatedUnion("type", [
  z.object({
    ...activityBase,
    type: z.literal(ACTIVITY_TYPE.FREE_TEXT),
    configuration: FreeTextConfigurationSchema,
  }),
  z.object({
    ...activityBase,
    type: z.literal(ACTIVITY_TYPE.SINGLE_CHOICE),
    configuration: z.object({
      prompt: z.string(),
      options: z.array(ChoiceOptionSchema),
    }),
  }),
]);

// Feedback on an Activity Response: automatic for single_choice, Instructor-authored for free_text.
export const ActivityResponseFeedbackSchema = z.object({
  judgment: ActivityResponseJudgmentSchema,
  message: z.string().trim().min(1).optional(),
  source: z.enum([FEEDBACK_SOURCE.AUTO, FEEDBACK_SOURCE.INSTRUCTOR]),
});

export type ActivityDefinition = z.infer<typeof ActivityDefinitionSchema>;
export type ActivityCreate = z.infer<typeof ActivityCreateSchema>;
/** An Activity as authored, before the schema applies its `required` default. */
export type ActivityCreateInput = z.input<typeof ActivityCreateSchema>;
export type Activity = z.infer<typeof ActivitySchema>;
export type ActivityAnswer = z.infer<typeof ActivityAnswerSchema>;
export type ActivityResponseJudgment = z.infer<
  typeof ActivityResponseJudgmentSchema
>;
export type ActivityResponseFeedback = z.infer<
  typeof ActivityResponseFeedbackSchema
>;
export type FreeTextConfiguration = z.infer<typeof FreeTextConfigurationSchema>;
export type SingleChoiceConfiguration = z.infer<
  typeof SingleChoiceConfigurationSchema
>;
export type ActivityConfiguration =
  | FreeTextConfiguration
  | SingleChoiceConfiguration;
