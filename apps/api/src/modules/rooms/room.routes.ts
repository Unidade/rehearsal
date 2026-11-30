import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { StatusCodes } from 'http-status-codes'
import { USER_ROLE } from '@rehearsal/shared'
import {
  ArchivedRoomSchema,
  RoomDeletionCommandSchema,
  RoomDraftUpdateCommandSchema,
  RoomDueDateExtensionCommandSchema,
  RoomLifecycleHttpErrorResponseSchema,
  RoomListSchema,
  RoomPathParametersSchema,
  RoomPublicationCommandSchema,
  RoomSchema,
} from '@rehearsal/shared/contracts/room'
import { ScenarioResultSchema } from '@rehearsal/shared/contracts/scenario'
import { requireInstructor, requireRoomAccess, requireRoomOwner } from '../../auth/authorization.js'
import * as roomsService from './room.service.js'
import { duplicateRoom } from '../scenarios/scenario.service.js'
import { replyWithDomainResult } from '../../transport/domain-error.http.js'
import { describeHttpErrorResponses } from '../../transport/http-error-response.schemas.js'

const roomLifecycleHttpErrorResponses = describeHttpErrorResponses(RoomLifecycleHttpErrorResponseSchema)

function parseOptionalRoomInstant(instant: string | null | undefined) {
  if (instant === undefined) return undefined
  return instant === null ? null : new Date(instant)
}

const roomsRoutes: FastifyPluginAsyncZod = async (fastify) => {
  fastify.get('/rooms', {
    schema: { response: { [StatusCodes.OK]: RoomListSchema, ...describeHttpErrorResponses() } },
  }, async (request) => {
    return roomsService.listVisibleRooms(fastify, request.actor)
  })

  fastify.get('/rooms/:id', {
    schema: {
      params: RoomPathParametersSchema,
      response: { [StatusCodes.OK]: RoomSchema, ...describeHttpErrorResponses() },
    },
  }, async (request, reply) => {
    await requireRoomAccess(fastify, request, request.params.id)
    return replyWithDomainResult(
      reply,
      await roomsService.getRoom(fastify, request.params.id, request.actor.role === USER_ROLE.INSTRUCTOR),
    )
  })

  fastify.patch('/rooms/:id', {
    schema: {
      params: RoomPathParametersSchema,
      body: RoomDraftUpdateCommandSchema,
      response: { [StatusCodes.OK]: RoomSchema, ...roomLifecycleHttpErrorResponses },
    },
  }, async (request, reply) => {
    await requireRoomOwner(fastify, request, request.params.id)
    return replyWithDomainResult(reply, await roomsService.updateRoomDraft(fastify, request.params.id, {
      ...request.body,
      dueAt: parseOptionalRoomInstant(request.body.dueAt),
    }))
  })

  fastify.post('/rooms/:id/publication', {
    schema: {
      params: RoomPathParametersSchema,
      body: RoomPublicationCommandSchema,
      response: { [StatusCodes.CREATED]: RoomSchema, ...roomLifecycleHttpErrorResponses },
    },
  }, async (request, reply) => {
    await requireRoomOwner(fastify, request, request.params.id)
    return replyWithDomainResult(reply.code(StatusCodes.CREATED), await roomsService.publishRoom(fastify, request.params.id, {
      ...request.body,
      dueAt: new Date(request.body.dueAt),
    }))
  })

  fastify.post('/rooms/:id/due-date-extensions', {
    schema: {
      params: RoomPathParametersSchema,
      body: RoomDueDateExtensionCommandSchema,
      response: { [StatusCodes.CREATED]: RoomSchema, ...roomLifecycleHttpErrorResponses },
    },
  }, async (request, reply) => {
    const actor = requireInstructor(request)
    await requireRoomOwner(fastify, request, request.params.id)
    return replyWithDomainResult(
      reply.code(StatusCodes.CREATED),
      await roomsService.extendRoomDueDate(fastify, request.params.id, actor.userId, new Date(request.body.dueAt)),
    )
  })

  fastify.post('/rooms/:id/archival', {
    schema: {
      params: RoomPathParametersSchema,
      response: { [StatusCodes.CREATED]: ArchivedRoomSchema, ...roomLifecycleHttpErrorResponses },
    },
  }, async (request, reply) => {
    await requireRoomOwner(fastify, request, request.params.id)
    return replyWithDomainResult(reply.code(StatusCodes.CREATED), await roomsService.archiveRoom(fastify, request.params.id))
  })

  fastify.post('/rooms/:id/duplicates', {
    schema: {
      params: RoomPathParametersSchema,
      response: { [StatusCodes.CREATED]: ScenarioResultSchema, ...describeHttpErrorResponses() },
    },
  }, async (request, reply) => {
    const actor = requireInstructor(request)
    await requireRoomOwner(fastify, request, request.params.id)
    return replyWithDomainResult(reply.code(StatusCodes.CREATED), await duplicateRoom(fastify, actor.userId, request.params.id))
  })

  fastify.delete('/rooms/:id', {
    schema: {
      params: RoomPathParametersSchema,
      body: RoomDeletionCommandSchema,
      response: { [StatusCodes.OK]: RoomSchema, ...roomLifecycleHttpErrorResponses },
    },
  }, async (request, reply) => {
    await requireRoomOwner(fastify, request, request.params.id)
    return replyWithDomainResult(
      reply,
      await roomsService.deleteRoom(fastify, request.params.id, request.body.confirmPermanentDataLoss),
    )
  })
}

export default roomsRoutes
