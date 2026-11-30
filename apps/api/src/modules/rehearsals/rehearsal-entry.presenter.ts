import { presentStudentRoomActivity } from '../activities/activity.repository.js'
import {
  CHAT_ROLE,
  REHEARSAL_MESSAGE_ROLE,
  type ChatRole,
  type RehearsalMessageRole,
} from '@rehearsal/shared'
import type { InferOk } from 'better-result'
import type { enterRoom } from './rehearsal-entry.service.js'

type RehearsalEntry = InferOk<Awaited<ReturnType<typeof enterRoom>>>

/** The browser renders a transcript in chat terms: the Student is the user. */
const CHAT_ROLE_BY_REHEARSAL_MESSAGE_ROLE = {
  [REHEARSAL_MESSAGE_ROLE.STUDENT]: CHAT_ROLE.USER,
  [REHEARSAL_MESSAGE_ROLE.STAKEHOLDER]: CHAT_ROLE.ASSISTANT,
  [REHEARSAL_MESSAGE_ROLE.SYSTEM]: CHAT_ROLE.SYSTEM,
} as const satisfies Record<RehearsalMessageRole, ChatRole>

/**
 * The single payload a Student's browser needs to render a Rehearsal it just
 * entered. Kept out of the route so the transport stays a thin seam and the
 * shape is testable without a Fastify request.
 */
export function presentRehearsalEntry(entry: RehearsalEntry) {
  return {
    rehearsalId: entry.rehearsal.id,
    workspace: {
      room: {
        id: entry.room.id,
        name: entry.room.name,
        instructorId: entry.room.instructorId,
        lifecycleState: entry.room.lifecycleState,
        dueAt: entry.room.dueAt?.toISOString() ?? null,
        conversationDurationSeconds: entry.room.conversationDurationSeconds,
        createdAt: entry.room.createdAt.toISOString(),
        updatedAt: entry.room.updatedAt.toISOString(),
      },
      configuration: entry.configuration && {
        roomId: entry.configuration.roomId,
        avatarAssetVersionId: entry.configuration.avatarAssetVersionId,
        backgroundImagePath: entry.background?.imagePath ?? '',
        automaticFeedbackVisible: entry.configuration.automaticFeedbackVisible,
      },
      avatar: entry.avatar && {
        id: entry.avatar.id,
        name: entry.stakeholder?.name ?? entry.avatar.label,
        modelPath: entry.avatar.modelPath,
        description: entry.stakeholder?.description ?? entry.avatar.description,
      },
      activities: entry.activities.map(presentStudentRoomActivity),
      rehearsal: {
        id: entry.rehearsal.id,
        roomId: entry.rehearsal.roomId,
        studentId: entry.rehearsal.studentId,
        lifecycleState: entry.rehearsal.lifecycleState,
        readyAt: entry.rehearsal.readyAt.toISOString(),
        startedAt: entry.rehearsal.startedAt?.toISOString() ?? null,
        completedAt: entry.rehearsal.completedAt?.toISOString() ?? null,
        updatedAt: entry.rehearsal.updatedAt.toISOString(),
      },
    },
    onboarding: entry.onboarding,
    messages: entry.messages.map((message) => ({
      id: message.id,
      role: CHAT_ROLE_BY_REHEARSAL_MESSAGE_ROLE[message.role],
      content: message.content,
      createdAt: message.createdAt.toISOString(),
      clientMessageId: message.clientMessageId,
      modality: message.modality,
      recordingSource: message.recordingSource,
      liveSessionId: message.liveSessionId,
    })),
    activityResponses: entry.activityResponses,
    review: entry.review,
    readOnlyReason: entry.readOnlyReason,
  }
}
