import { USER_ROLE } from '@rehearsal/shared'
import { ProvisionedStudentSchema, StudentProvisioningCommandSchema } from '@rehearsal/shared/contracts/student'
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { StatusCodes } from 'http-status-codes'
import { requireInstructor } from '../../auth/authorization.js'
import { replyWithDomainResult } from '../../transport/domain-error.http.js'
import { describeHttpErrorResponses } from '../../transport/http-error-response.schemas.js'
import { provisionUser } from './user.service.js'

/** Instructor-driven account creation. Students never self-register. */
const userRoutes: FastifyPluginAsyncZod = async (fastify) => {
  fastify.post('/instructor/students', {
    schema: {
      body: StudentProvisioningCommandSchema,
      response: { [StatusCodes.CREATED]: ProvisionedStudentSchema, ...describeHttpErrorResponses() },
    },
  }, async (request, reply) => {
    requireInstructor(request)
    const studentResult = await provisionUser(fastify.db, { ...request.body, role: USER_ROLE.STUDENT })
    if (studentResult.isErr()) return replyWithDomainResult(reply, studentResult)
    const student = studentResult.value
    return reply.code(StatusCodes.CREATED).send({ id: student.id, name: student.name, email: student.email })
  })
}

export default userRoutes
