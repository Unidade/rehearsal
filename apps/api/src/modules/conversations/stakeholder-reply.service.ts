import {
  REHEARSAL_MESSAGE_ROLE,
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
import { getOpenRehearsal } from '../rehearsals/rehearsal.service.js'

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
    const recordResult = await getOpenRehearsal(fastify, rehearsalId, studentId)
    if (recordResult.isErr()) return recordResult
    const { rehearsal } = recordResult.value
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
      .where(eq(roomStakeholders.roomId, rehearsal.roomId))
      .get()

    const appendedStudent = await messageRepository.appendRehearsalMessage(
      fastify,
      {
        rehearsalId: rehearsal.id,
        role: REHEARSAL_MESSAGE_ROLE.STUDENT,
        content,
        clientMessageId,
      },
    )
    if (appendedStudent.isErr()) return appendedStudent
    const studentMessage = appendedStudent.value
    const transcript = await messageRepository.listRehearsalMessagesById(
      fastify,
      rehearsal.id,
    )
    const storedReply = transcript.find(
      (message) =>
        message.sequence > studentMessage.sequence &&
        message.role === REHEARSAL_MESSAGE_ROLE.STAKEHOLDER,
    )
    if (storedReply) {
      return Result.ok({
        id: storedReply.id,
        content: storedReply.content,
        createdAt: storedReply.createdAt.toISOString(),
      })
    }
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
      return Result.err(
        new StakeholderReplyEmptyError({ rehearsalId: rehearsal.id }),
      )

    const saved = await messageRepository.appendRehearsalMessage(fastify, {
      rehearsalId: rehearsal.id,
      role: REHEARSAL_MESSAGE_ROLE.STAKEHOLDER,
      content: reply,
    })
    if (saved.isErr()) return saved
    return Result.ok({
      id: saved.value.id,
      content: saved.value.content,
      createdAt: saved.value.createdAt.toISOString(),
    })
  })
}
