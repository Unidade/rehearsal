import { USER_ROLE } from '@rehearsal/shared'
import { StudentRehearsalDashboardSchema } from '@rehearsal/shared/contracts/student'
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { StatusCodes } from 'http-status-codes'
import { httpError } from '../../shared/http/http-error.js'
import { describeHttpErrorResponses } from '../../transport/http-error-response.schemas.js'
import {
  listStudentRehearsals,
} from './student-workspace.service.js'

/** The Student's own view of the work assigned to them. */
const studentRoutes: FastifyPluginAsyncZod = async (fastify) => {
  fastify.get('/student/rehearsals', {
    schema: { response: { [StatusCodes.OK]: StudentRehearsalDashboardSchema, ...describeHttpErrorResponses() } },
  }, async (request) => {
    if (request.actor.role !== USER_ROLE.STUDENT) httpError(StatusCodes.FORBIDDEN, 'student role required')
    return { rehearsals: await listStudentRehearsals(fastify, request.actor.userId) }
  })
}

export default studentRoutes
