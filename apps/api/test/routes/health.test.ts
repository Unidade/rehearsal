import assert from 'node:assert/strict'
import { onTestFinished, test } from 'vitest'
import { buildRehearsalTestServer } from '../helpers/rehearsal-test-server'

test('health reports sqlite availability through the route', async () => {
  const server = await buildRehearsalTestServer()
  const { app } = server
  onTestFinished(() => server.closeRehearsalTestServer())

  // Public: the Compose healthcheck carries no session.
  const available = await app.inject({ method: 'GET', url: '/api/health' })
  assert.equal(available.statusCode, 200)
  assert.deepEqual(available.json(), { ok: true, database: 'up' })
  assert.equal(available.headers['cache-control'], 'private, no-store')

  app.databaseClient.close()
  const unavailable = await app.inject({ method: 'GET', url: '/api/health' })
  assert.equal(unavailable.statusCode, 503)
  assert.deepEqual(unavailable.json(), { ok: false, database: 'down' })
})
