import { randomUUID } from 'node:crypto'
import { desc, eq } from 'drizzle-orm'
import type { RehearsalFeedbackJournalEventType } from '@rehearsal/shared'
import type { AppDatabaseTransaction } from '../../db/database.js'
import { rehearsalFeedbackJournalEvents } from '../../db/domain.schema.js'

/**
 * Records that Instructor feedback on a Rehearsal changed, inside the
 * transaction that changed it. The per-Rehearsal version is what the Student's
 * live stream cursor tracks; writers are serialized, and the unique
 * (Rehearsal, version) pair refuses a duplicate if they ever are not.
 */
export async function appendRehearsalFeedbackJournalEvent(
  transaction: AppDatabaseTransaction,
  rehearsalId: string,
  eventType: RehearsalFeedbackJournalEventType,
  occurredAt: Date,
) {
  const latest = await transaction
    .select({ feedbackVersion: rehearsalFeedbackJournalEvents.feedbackVersion })
    .from(rehearsalFeedbackJournalEvents)
    .where(eq(rehearsalFeedbackJournalEvents.rehearsalId, rehearsalId))
    .orderBy(desc(rehearsalFeedbackJournalEvents.feedbackVersion))
    .limit(1)
    .get()
  await transaction
    .insert(rehearsalFeedbackJournalEvents)
    .values({
      id: randomUUID(),
      rehearsalId,
      eventType,
      feedbackVersion: (latest?.feedbackVersion ?? 0) + 1,
      occurredAt,
    })
    .run()
}
