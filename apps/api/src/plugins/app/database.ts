import type { FastifyPluginAsync } from 'fastify'
import fp from 'fastify-plugin'
import {
  createDatabase,
  isInMemorySqlitePath,
  type AppDatabase,
} from '../../db/database.js'
import { provisionRehearsalCatalog } from '../../modules/rehearsal-assets/rehearsal-catalog.repository.js'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'

declare module 'fastify' {
  interface FastifyInstance {
    db: AppDatabase
    databaseClient: Awaited<ReturnType<typeof createDatabase>>['client']
    rehearsalMediaRoot: string
  }
}

const databasePlugin: FastifyPluginAsync = async (fastify) => {
  const { db, client } = await createDatabase(fastify.config.DATABASE_PATH)
  const ephemeral = isInMemorySqlitePath(fastify.config.DATABASE_PATH)
  const mediaRoot = ephemeral
    ? await mkdtemp(join(tmpdir(), 'rehearsal-media-'))
    : join(
        dirname(resolve(fastify.config.DATABASE_PATH.replace(/^file:/, ''))),
        'media',
      )
  await mkdir(mediaRoot, { recursive: true })

  fastify.decorate('db', db)
  fastify.decorate('databaseClient', client)
  fastify.decorate('rehearsalMediaRoot', mediaRoot)
  fastify.addHook('onClose', async () => {
    client.close()
    if (ephemeral) await rm(mediaRoot, { recursive: true, force: true })
  })
  await provisionRehearsalCatalog(db, mediaRoot)
}

export default fp(databasePlugin, {
  name: 'database',
  dependencies: ['@fastify/env'],
})
