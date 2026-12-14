import { runDatabaseWriteTransaction } from '../../db/database.js'
import {
  REHEARSAL_MESSAGE_ROLE,
  REHEARSAL_MESSAGE_MODALITY,
  REHEARSAL_MESSAGE_PROVENANCE,
  REHEARSAL_MESSAGE_PURPOSE,
  REHEARSAL_MESSAGE_RECORDING_SOURCE,
  type RehearsalMessageProvenance,
  type RehearsalMessageRole,
} from '@rehearsal/shared'
import { randomUUID } from 'node:crypto'
import { and, asc, eq, sql } from 'drizzle-orm'
import { Result } from 'better-result'
import type { FastifyInstance } from 'fastify'
import type { AppDatabaseTransaction } from '../../db/database.js'
import { messages } from '../../db/domain.schema.js'
import { RehearsalMessageIdentityConflictError } from './stakeholder-conversation-error.js'

type RehearsalMessageCommand = {
  rehearsalId: string
  role: RehearsalMessageRole
  provenance?: RehearsalMessageProvenance
  content: string
  clientMessageId?: string
  replyToMessageId?: string
  createdAt?: Date
  modality?: typeof messages.$inferSelect.modality
  purpose?: typeof messages.$inferSelect.purpose
  recordingSource?: typeof messages.$inferSelect.recordingSource
  liveSessionId?: string
  agentEventId?: string
}

/** Identity checking, sequence allocation and Evidence insertion share a write transaction. */
export async function appendRehearsalMessageInTransaction(
  transaction: AppDatabaseTransaction,
  params: RehearsalMessageCommand,
) {
  const modality =
    params.modality ??
    (params.role === REHEARSAL_MESSAGE_ROLE.SYSTEM
      ? REHEARSAL_MESSAGE_MODALITY.NONE
      : REHEARSAL_MESSAGE_MODALITY.TEXT)
  const purpose =
    params.purpose ??
    (params.role === REHEARSAL_MESSAGE_ROLE.SYSTEM
      ? REHEARSAL_MESSAGE_PURPOSE.SYSTEM
      : REHEARSAL_MESSAGE_PURPOSE.TURN)
  // Two workers may finish the same generation with different text.
  // The first committed answer owns the turn.
  if (params.replyToMessageId) {
    const reply = await transaction
      .select()
      .from(messages)
      .where(
        and(
          eq(messages.rehearsalId, params.rehearsalId),
          eq(messages.replyToMessageId, params.replyToMessageId),
        ),
      )
      .get()
    if (reply) return Result.ok(reply)
  }
  const conditions = []
  if (params.clientMessageId !== undefined)
    conditions.push(
      and(
        eq(messages.rehearsalId, params.rehearsalId),
        eq(messages.clientMessageId, params.clientMessageId),
      ),
    )
  if (params.liveSessionId && params.agentEventId)
    conditions.push(
      and(
        eq(messages.liveSessionId, params.liveSessionId),
        eq(messages.agentEventId, params.agentEventId),
      ),
    )
  if (purpose === REHEARSAL_MESSAGE_PURPOSE.OPENING)
    conditions.push(
      and(
        eq(messages.rehearsalId, params.rehearsalId),
        eq(messages.purpose, REHEARSAL_MESSAGE_PURPOSE.OPENING),
      ),
    )
  for (const condition of conditions) {
    const stored = await transaction
      .select()
      .from(messages)
      .where(condition)
      .get()
    if (stored) {
      if (
        stored.rehearsalId !== params.rehearsalId ||
        stored.role !== params.role ||
        stored.content !== params.content ||
        stored.modality !== modality ||
        stored.purpose !== purpose
      ) {
        return Result.err(
          new RehearsalMessageIdentityConflictError({
            rehearsalId: params.rehearsalId,
          }),
        )
      }
      return Result.ok(stored)
    }
  }
  const next = await transaction
    .select({ value: sql<number>`coalesce(max(${messages.sequence}), 0) + 1` })
    .from(messages)
    .where(eq(messages.rehearsalId, params.rehearsalId))
    .get()
  const row = await transaction
    .insert(messages)
    .values({
      id: randomUUID(),
      rehearsalId: params.rehearsalId,
      sequence: Number(next?.value ?? 1),
      role: params.role,
      provenance:
        params.provenance ?? REHEARSAL_MESSAGE_PROVENANCE.SERVER_ATTESTED,
      content: params.content,
      clientMessageId: params.clientMessageId ?? null,
      replyToMessageId: params.replyToMessageId ?? null,
      modality,
      purpose,
      recordingSource:
        params.recordingSource ?? REHEARSAL_MESSAGE_RECORDING_SOURCE.API,
      liveSessionId: params.liveSessionId ?? null,
      agentEventId: params.agentEventId ?? null,
      createdAt: params.createdAt ?? new Date(),
    })
    .returning()
    .get()
  return Result.ok(row)
}

export function appendRehearsalMessage(
  fastify: FastifyInstance,
  params: RehearsalMessageCommand,
) {
  return runDatabaseWriteTransaction(fastify.db, (transaction) =>
    appendRehearsalMessageInTransaction(transaction, params),
  )
}

export function listRehearsalMessagesById(
  fastify: FastifyInstance,
  rehearsalId: string,
) {
  return fastify.db
    .select()
    .from(messages)
    .where(eq(messages.rehearsalId, rehearsalId))
    .orderBy(asc(messages.sequence))
    .all()
}
