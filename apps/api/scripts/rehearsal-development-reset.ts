/** Development-only replacement of a disposable Student Rehearsal. */
import { and, eq, isNull } from 'drizzle-orm'
import { USER_ROLE, ROOM_LIFECYCLE_STATE } from '@rehearsal/shared'
import { user } from '../src/db/auth.schema'
import type { AppDatabase } from '../src/db/database'
import { liveAgentSessions, rehearsals, rooms } from '../src/db/domain.schema'
import {
  createReadyRehearsalLifecycleRecord,
  currentRehearsalLifecycleInstant,
} from '../src/modules/rehearsals/rehearsal-lifecycle.repository'

export type RehearsalDevelopmentResetTarget = {
  studentEmail: string
  rehearsalId: string
}
export function assertRehearsalDevelopmentResetEnvironment(
  nodeEnvironment: string | undefined,
) {
  if (nodeEnvironment !== 'development')
    throw new Error(
      'rehearsal reset requires NODE_ENV=development to be set explicitly',
    )
}
export async function resetStudentRehearsalForDevelopment(
  database: AppDatabase,
  target: RehearsalDevelopmentResetTarget,
) {
  return database.transaction(async (transaction) => {
    const student = await transaction
      .select()
      .from(user)
      .where(eq(user.email, target.studentEmail.trim().toLowerCase()))
      .get()
    if (student?.role !== USER_ROLE.STUDENT)
      throw new Error(
        `no student account is registered as ${target.studentEmail}`,
      )
    const rehearsal = await transaction
      .select()
      .from(rehearsals)
      .where(
        and(
          eq(rehearsals.id, target.rehearsalId),
          eq(rehearsals.studentId, student.id),
        ),
      )
      .get()
    if (!rehearsal)
      throw new Error(
        `rehearsal ${target.rehearsalId} does not belong to ${target.studentEmail}`,
      )
    const current = await transaction
      .select()
      .from(liveAgentSessions)
      .where(
        and(
          eq(liveAgentSessions.rehearsalId, rehearsal.id),
          isNull(liveAgentSessions.endedAt),
        ),
      )
      .get()
    if (current)
      throw new Error(
        `rehearsal ${rehearsal.id} still has an open live session; end it before resetting`,
      )
    const room = await transaction
      .select()
      .from(rooms)
      .where(eq(rooms.id, rehearsal.roomId))
      .get()
    if (
      !room ||
      room.lifecycleState !== ROOM_LIFECYCLE_STATE.PUBLISHED ||
      !room.dueAt ||
      room.dueAt <= new Date()
    )
      throw new Error('development reset requires an available Published Room')
    await transaction
      .delete(rehearsals)
      .where(eq(rehearsals.id, rehearsal.id))
      .run()
    const replacement = await createReadyRehearsalLifecycleRecord(
      transaction,
      room,
      student.id,
      currentRehearsalLifecycleInstant(),
    )
    if (replacement.isErr()) throw replacement.error
    return { rehearsalId: replacement.value.rehearsalId, studentId: student.id }
  })
}
