import { z } from "zod";
import { ActivityCreateSchema } from "../types/activity.js";
import { RoomLifecycleStateSchema } from "../types/lifecycle.js";
import { StakeholderPromptAuthoringSpecificationSchema } from "../types/stakeholder-prompt-authoring.js";

export const ScenarioDraftSchema = z.strictObject({
  name: z.string().trim().min(1),
  dueAt: z.iso.datetime().nullable().default(null),
  authoringTimezone: z.string().trim().min(1).nullable().default(null),
  conversationDurationSeconds: z
    .number()
    .int()
    .positive()
    .nullable()
    .default(600),
  stakeholder: z.strictObject({
    name: z.string().trim().min(1),
    description: z.string().trim().nullable().default(null),
    systemPrompt: z.string().trim().min(1),
    firstMessage: z.string().trim().min(1),
    avatarAssetVersionId: z.string().trim().min(1),
    backgroundAssetVersionId: z.string().trim().min(1),
    speechProfileId: z.string().trim().min(1),
    automaticFeedbackVisible: z.boolean().default(false),
    voiceEnabled: z.boolean().default(true),
    promptAuthoringSpecification:
      StakeholderPromptAuthoringSpecificationSchema.nullable().default(null),
  }),
  activities: z
    .array(ActivityCreateSchema)
    .default([])
    .superRefine((activities, context) => {
      const ids = activities.flatMap((activity) =>
        activity.id ? [activity.id] : [],
      );
      if (new Set(ids).size !== ids.length)
        context.addIssue({
          code: "custom",
          message: "activity ids must be unique",
        });
    }),
});

export type ScenarioDraft = z.infer<typeof ScenarioDraftSchema>;
/** A draft as authored, before the schema fills in its defaults. */
export type ScenarioDraftInput = z.input<typeof ScenarioDraftSchema>;

export const ScenarioRoomPathParametersSchema = z.object({
  roomId: z.string().min(1),
});

/** What every command that produces or rewrites a Draft Room answers with. */
export const ScenarioResultSchema = z.object({
  id: z.string(),
  invitationCode: z.string().nullable(),
  lifecycleState: RoomLifecycleStateSchema,
});
export type ScenarioResult = z.infer<typeof ScenarioResultSchema>;
