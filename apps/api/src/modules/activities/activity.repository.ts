import { randomUUID } from 'node:crypto'
import { and, asc, eq } from 'drizzle-orm'
import {
  ACTIVITY_TYPE,
  ActivityDefinitionSchema,
  type ActivityCreate,
} from '@rehearsal/shared'
import type { AppDatabase, AppDatabaseTransaction } from '../../db/database.js'
import {
  roomActivities,
  roomActivityChoiceRules,
  roomActivityOptions,
} from '../../db/domain.schema.js'

type ActivityDatabase = AppDatabase | AppDatabaseTransaction

/** Loads the Instructor definition; Student presenters must omit the grading rule. */
export async function listRoomActivityDefinitions(
  database: ActivityDatabase,
  roomId: string,
) {
  const rows = await database
    .select()
    .from(roomActivities)
    .where(eq(roomActivities.roomId, roomId))
    .orderBy(asc(roomActivities.position))
    .all()
  return Promise.all(
    rows.map(async (row) => {
      const rule =
        row.type === ACTIVITY_TYPE.SINGLE_CHOICE
          ? await database
              .select()
              .from(roomActivityChoiceRules)
              .where(eq(roomActivityChoiceRules.activityId, row.id))
              .get()
          : undefined
      const definition =
        row.type === ACTIVITY_TYPE.FREE_TEXT
          ? ActivityDefinitionSchema.parse({
              type: row.type,
              configuration: { prompt: row.prompt },
            })
          : ActivityDefinitionSchema.parse({
              type: row.type,
              configuration: {
                prompt: row.prompt,
                options: (
                  await database
                    .select()
                    .from(roomActivityOptions)
                    .where(eq(roomActivityOptions.activityId, row.id))
                    .orderBy(asc(roomActivityOptions.position))
                    .all()
                ).map((option) => ({
                  id: option.optionId,
                  label: option.label,
                })),
                correctOptionId: rule?.correctOptionId,
                feedback: {
                  correct: rule?.correctFeedback ?? undefined,
                  incorrect: rule?.incorrectFeedback ?? undefined,
                },
              },
            })
      return { ...row, ...definition }
    }),
  )
}

export async function findRoomActivityDefinition(
  database: ActivityDatabase,
  activityId: string,
  roomId: string,
) {
  return (await listRoomActivityDefinitions(database, roomId)).find(
    (activity) => activity.id === activityId,
  )
}

export async function persistRoomActivityDefinition(
  transaction: AppDatabaseTransaction,
  roomId: string,
  definition: ActivityCreate,
  position: number,
  now: Date,
) {
  const parsed = ActivityDefinitionSchema.parse(definition)
  const id = definition.id ?? randomUUID()
  const existing = await transaction
    .select()
    .from(roomActivities)
    .where(and(eq(roomActivities.id, id), eq(roomActivities.roomId, roomId)))
    .get()
  const values = {
    title: definition.title,
    type: parsed.type,
    prompt: parsed.configuration.prompt,
    required: definition.required,
    position,
    updatedAt: now,
  }
  if (existing) {
    await transaction
      .delete(roomActivityChoiceRules)
      .where(eq(roomActivityChoiceRules.activityId, id))
      .run()
    await transaction
      .delete(roomActivityOptions)
      .where(eq(roomActivityOptions.activityId, id))
      .run()
    await transaction
      .update(roomActivities)
      .set(values)
      .where(eq(roomActivities.id, id))
      .run()
  } else {
    await transaction
      .insert(roomActivities)
      .values({ id, roomId, ...values, createdAt: now })
      .run()
  }
  if (parsed.type === ACTIVITY_TYPE.SINGLE_CHOICE) {
    for (const [
      optionPosition,
      option,
    ] of parsed.configuration.options.entries()) {
      await transaction
        .insert(roomActivityOptions)
        .values({
          activityId: id,
          optionId: option.id,
          label: option.label,
          position: optionPosition,
        })
        .run()
    }
    await transaction
      .insert(roomActivityChoiceRules)
      .values({
        activityId: id,
        correctOptionId: parsed.configuration.correctOptionId,
        correctFeedback: parsed.configuration.feedback?.correct,
        incorrectFeedback: parsed.configuration.feedback?.incorrect,
      })
      .run()
  }
  return id
}

export function presentStudentRoomActivity(
  activity: Awaited<ReturnType<typeof listRoomActivityDefinitions>>[number],
) {
  return {
    id: activity.id,
    roomId: activity.roomId,
    title: activity.title,
    type: activity.type,
    position: activity.position,
    required: activity.required,
    configuration:
      activity.type === ACTIVITY_TYPE.SINGLE_CHOICE
        ? {
            prompt: activity.configuration.prompt,
            options: activity.configuration.options,
          }
        : activity.configuration,
  }
}
