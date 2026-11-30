import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { eq } from 'drizzle-orm'
import fp from 'fastify-plugin'
import type { FastifyPluginAsync } from 'fastify'
import { mediaObjects } from '../../db/domain.schema.js'

/** A digest URL never serves bytes that disagree with its approved object. */
const rehearsalPublicMediaPlugin: FastifyPluginAsync = async (fastify) => {
  fastify.get<{ Params: { contentHash: string } }>(
    '/assets/rehearsal/media/:contentHash',
    async (request, reply) => {
      if (!/^[0-9a-f]{64}$/.test(request.params.contentHash))
        return reply.code(404).send()
      const object = await fastify.db
        .select()
        .from(mediaObjects)
        .where(eq(mediaObjects.contentHash, request.params.contentHash))
        .get()
      if (!object) return reply.code(404).send()
      const bytes = await readFile(
        join(fastify.rehearsalMediaRoot, object.storageKey),
      )
      if (
        createHash('sha256').update(bytes).digest('hex') !== object.contentHash
      ) {
        fastify.log.error(
          { mediaObjectId: object.id },
          'approved immutable media content changed',
        )
        return reply.code(503).send()
      }
      reply.header('Cache-Control', 'public, max-age=31536000, immutable')
      reply.header('ETag', `"${object.contentHash}"`)
      return reply.type(object.mimeType).send(bytes)
    },
  )
}

export default fp(rehearsalPublicMediaPlugin, {
  name: 'rehearsal-public-media',
  dependencies: ['database'],
})
