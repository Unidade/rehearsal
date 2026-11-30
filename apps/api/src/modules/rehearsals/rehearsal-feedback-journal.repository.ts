import { randomUUID } from 'node:crypto'
import { sql } from 'drizzle-orm'
import type { RehearsalFeedbackJournalEventType } from '@rehearsal/shared'
import type { AppDatabaseTransaction } from '../../db/database.js'
import { rehearsalFeedbackJournalEvents } from '../../db/domain.schema.js'

/**
 * Records that Instructor feedback on a Rehearsal changed, inside the
 * transaction that changed it. The per-Rehearsal version is what the Student's
 * live stream cursor tracks. It is computed inside the INSERT itself, so the
 * read and the write are one statement under SQLite's write lock even when
 * several API processes share the database.
 */
export async function appendRehearsalFeedbackJournalEvent(
  transaction: AppDatabaseTransaction,
  rehearsalId: string,
  eventType: RehearsalFeedbackJournalEventType,
  occurredAt: Date,
) {
  const journal = rehearsalFeedbackJournalEvents
  await transaction.run(sql`
    INSERT INTO ${journal} (
      ${sql.identifier(journal.id.name)},
      ${sql.identifier(journal.rehearsalId.name)},
      ${sql.identifier(journal.eventType.name)},
      ${sql.identifier(journal.feedbackVersion.name)},
      ${sql.identifier(journal.occurredAt.name)}
    )
    SELECT ${randomUUID()}, ${rehearsalId}, ${eventType},
      COALESCE(MAX(${journal.feedbackVersion}), 0) + 1,
      ${Math.floor(occurredAt.getTime() / 1000)}
    FROM ${journal}
    WHERE ${journal.rehearsalId} = ${rehearsalId}
  `)
}
