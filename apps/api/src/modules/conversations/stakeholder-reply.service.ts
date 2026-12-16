import {
  REHEARSAL_MESSAGE_ROLE,
  REHEARSAL_MESSAGE_RECORDING_SOURCE,
  REHEARSAL_MESSAGE_PURPOSE,
  buildStakeholderPersona,
} from '@rehearsal/shared'
import { Result } from 'better-result'
import { eq } from 'drizzle-orm'
import type { FastifyInstance } from 'fastify'
import {
  roomExperienceConfigurations,
  roomStakeholders,
  speechProfileVersions,
} from '../../db/domain.schema.js'
import { StakeholderReplyEmptyError } from './stakeholder-conversation-error.js'
import * as messageRepository from './message.repository.js'
import { generateReply } from './stakeholder-language-model.gateway.js'
import { runDatabaseWriteTransaction } from '../../db/database.js'
import { REHEARSAL_CAPABILITY } from '../rehearsals/rehearsal-lifecycle.js'
import { authorizeStudentRehearsalCommand } from '../rehearsals/rehearsal.service.js'

const pendingRehearsalTurns = new Map<string, Promise<void>>()

async function serializeRehearsalTurn<T>(
  rehearsalId: string,
  operation: () => Promise<T>,
): Promise<T> {
  const previousTurn =
    pendingRehearsalTurns.get(rehearsalId) ?? Promise.resolve()
  let releaseTurn!: () => void
  const currentTurn = new Promise<void>((resolve) => {
    releaseTurn = resolve
  })
  pendingRehearsalTurns.set(rehearsalId, currentTurn)
  await previousTurn
  try {
    return await operation()
  } finally {
    releaseTurn()
    if (pendingRehearsalTurns.get(rehearsalId) === currentTurn) {
      pendingRehearsalTurns.delete(rehearsalId)
    }
  }
}

/**
 * The typed-chat path. Voice turns never come through here — those run inside
 * the LiveKit Agent, which persists them through the live-agent module.
 *
 * The Student's message is stored under the browser's client id before the
 * reply is generated, so a failed reply can leave it stored. Resending that id
 * stores nothing new: it answers with the reply already stored after the
 * message, or generates the reply it never got.
 */
export async function replyToStudent(
  fastify: FastifyInstance,
  rehearsalId: string,
  studentId: string,
  content: string,
  clientMessageId: string,
) {
  return serializeRehearsalTurn(rehearsalId, async () => {
    const started = await runDatabaseWriteTransaction(
      fastify.db,
      async (transaction) => {
        const record = await authorizeStudentRehearsalCommand(
          transaction,
          rehearsalId,
          studentId,
          REHEARSAL_CAPABILITY.STAKEHOLDER_CONVERSATION,
        )
        if (record.isErr()) return record
        const appended =
          await messageRepository.appendRehearsalMessageInTransaction(
            transaction,
            {
              rehearsalId,
              role: REHEARSAL_MESSAGE_ROLE.STUDENT,
              content,
              clientMessageId,
            },
          )
        if (appended.isErr()) return appended
        return Result.ok({
          studentMessage: appended.value,
          roomId: record.value.roomId,
        })
      },
    )
    if (started.isErr()) return started
    const { studentMessage, roomId } = started.value
    const transcript = await messageRepository.listRehearsalMessagesById(
      fastify,
      rehearsalId,
    )
    // Older databases have no explicit link. Only an adjacent API turn
    // can be treated as a legacy answer, never a later or spoken reply.
    const storedReply =
      transcript.find(
        (message) => message.replyToMessageId === studentMessage.id,
      ) ??
      transcript.find(
        (message) =>
          message.replyToMessageId === null &&
          message.sequence === studentMessage.sequence + 1 &&
          message.recordingSource === REHEARSAL_MESSAGE_RECORDING_SOURCE.API &&
          message.purpose === REHEARSAL_MESSAGE_PURPOSE.TURN &&
          message.role === REHEARSAL_MESSAGE_ROLE.STAKEHOLDER,
      )
    if (storedReply) {
      return Result.ok({
        id: storedReply.id,
        content: storedReply.content,
        createdAt: storedReply.createdAt.toISOString(),
      })
    }
    const configuration = await fastify.db
      .select({
        name: roomStakeholders.name,
        description: roomStakeholders.description,
        systemPrompt: roomStakeholders.systemPrompt,
        pipeline: speechProfileVersions.pipeline,
      })
      .from(roomStakeholders)
      .innerJoin(
        roomExperienceConfigurations,
        eq(roomExperienceConfigurations.roomId, roomStakeholders.roomId),
      )
      .innerJoin(
        speechProfileVersions,
        eq(
          speechProfileVersions.id,
          roomExperienceConfigurations.speechProfileVersionId,
        ),
      )
      .where(eq(roomStakeholders.roomId, roomId))
      .get()
    const history = transcript.filter(
      (message) => message.sequence < studentMessage.sequence,
    )

    const replyResult = await generateReply(fastify, {
      systemPrompt: configuration
        ? buildStakeholderPersona(configuration, configuration.pipeline.locale)
        : null,
      history: history.map((message) => ({
        role: message.role,
        content: message.content,
      })),
      utterance: studentMessage.content,
    })
    if (replyResult.isErr()) return replyResult
    const reply = replyResult.value
    if (!reply)
      return Result.err(new StakeholderReplyEmptyError({ rehearsalId }))

    const saved = await runDatabaseWriteTransaction(
      fastify.db,
      async (transaction) => {
        const record = await authorizeStudentRehearsalCommand(
          transaction,
          rehearsalId,
          studentId,
          REHEARSAL_CAPABILITY.STAKEHOLDER_CONVERSATION,
        )
        if (record.isErr()) return record
        return messageRepository.appendRehearsalMessageInTransaction(
          transaction,
          {
            rehearsalId,
            role: REHEARSAL_MESSAGE_ROLE.STAKEHOLDER,
            replyToMessageId: studentMessage.id,
            content: reply,
          },
        )
      },
    )
    if (saved.isErr()) return saved
    return Result.ok({
      id: saved.value.id,
      content: saved.value.content,
      createdAt: saved.value.createdAt.toISOString(),
    })
  })
}
