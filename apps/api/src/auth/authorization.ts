import type { FastifyInstance, FastifyRequest } from 'fastify'
import { and, eq } from 'drizzle-orm'
import { rehearsals, rooms } from '../db/domain.schema.js'
import { httpError } from '../shared/http/http-error.js'
import { USER_ROLE } from '@rehearsal/shared'

export function requireInstructor(request: FastifyRequest) {
  if (request.actor.role !== USER_ROLE.INSTRUCTOR) httpError(403, 'instructor access required')
  return request.actor
}

export async function requireRoomOwner(
  fastify: FastifyInstance,
  request: FastifyRequest,
  roomId: string,
) {
  const actor = requireInstructor(request)
  const room = await fastify.db.select({ instructorId: rooms.instructorId })
    .from(rooms)
    .where(eq(rooms.id, roomId))
    .get()
  if (!room) httpError(404, 'room not found')
  if (room.instructorId !== actor.userId) httpError(403, 'room owner access required')
}

export async function requireRoomAccess(
  fastify: FastifyInstance,
  request: FastifyRequest,
  roomId: string,
) {
  if (request.actor.role === USER_ROLE.INSTRUCTOR) {
    await requireRoomOwner(fastify, request, roomId)
    return
  }

  const rehearsal = await fastify.db.select({ id: rehearsals.id })
    .from(rehearsals)
    .where(and(eq(rehearsals.roomId, roomId), eq(rehearsals.studentId, request.actor.userId)))
    .get()
  if (!rehearsal) httpError(403, 'rehearsal access required')
}
