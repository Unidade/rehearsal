import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { onTestFinished, test } from 'vitest'
import { buildRehearsalTestServer, REHEARSAL_TEST_WEB_CLIENT_ROOT } from '../helpers/rehearsal-test-server'

const BROWSER_DOCUMENT_HEADERS = {
  accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'sec-fetch-mode': 'navigate',
}

test('a signed-out browser loads the SPA document, its chunks, and public files', async () => {
  const server = await buildRehearsalTestServer()
  const { app } = server
  onTestFinished(() => server.closeRehearsalTestServer())
  const indexHtml = await readFile(join(REHEARSAL_TEST_WEB_CLIENT_ROOT, 'index.html'), 'utf8')

  for (const url of ['/', '/login?redirect=%2Fstudent', '/student/rehearsal/7d3c2c1e-0000-4000-8000-000000000000', '/instructor/rooms']) {
    const document = await app.inject({ method: 'GET', url, headers: BROWSER_DOCUMENT_HEADERS })
    assert.equal(document.statusCode, 200, url)
    assert.match(document.headers['content-type'] ?? '', /^text\/html/)
    assert.equal(document.headers['cache-control'], 'no-cache')
    assert.equal(document.body, indexHtml)
  }

  const chunk = await app.inject({ method: 'GET', url: '/static/index-fixture.js' })
  assert.equal(chunk.statusCode, 200)
  assert.match(chunk.headers['content-type'] ?? '', /javascript/)
  assert.equal(chunk.headers['cache-control'], 'public, max-age=31536000, immutable')

  const publicFile = await app.inject({ method: 'GET', url: '/manifest.json' })
  assert.equal(publicFile.statusCode, 200)
  assert.equal(publicFile.headers['cache-control'], 'no-cache')

  const headDocument = await app.inject({ method: 'HEAD', url: '/student', headers: BROWSER_DOCUMENT_HEADERS })
  assert.equal(headDocument.statusCode, 200)
})

test('API, media, and chunk misses stay JSON 404s, never the SPA document', async () => {
  const server = await buildRehearsalTestServer()
  const { app } = server
  onTestFinished(() => server.closeRehearsalTestServer())

  for (const url of [
    '/api/does-not-exist',
    '/api/live-agent/does-not-exist',
    '/assets/rehearsal/avatars/missing.glb',
    // A tab still running the previous deploy asks for a chunk whose hash no
    // longer exists; it must fail as a missing module, not parse HTML as JS.
    '/static/index-previous-deploy.js',
    '/documentation-private/x',
  ]) {
    const miss = await app.inject({ method: 'GET', url, headers: BROWSER_DOCUMENT_HEADERS })
    if (url.startsWith('/documentation-private')) {
      // Not a reserved prefix: only the lookalike of one, so a navigation to it is the SPA's.
      assert.equal(miss.statusCode, 200, url)
      continue
    }
    assert.notEqual(miss.statusCode, 200, url)
    assert.match(miss.headers['content-type'] ?? '', /^application\/json/, url)
  }

  const staleChunk = await app.inject({ method: 'GET', url: '/static/index-previous-deploy.js' })
  assert.equal(staleChunk.statusCode, 404)
  assert.match(staleChunk.json().message, /not found/)

  // A non-document request for a client route is not a navigation.
  const scriptLikeRequest = await app.inject({ method: 'GET', url: '/student', headers: { accept: '*/*' } })
  assert.equal(scriptLikeRequest.statusCode, 404)
  assert.match(scriptLikeRequest.headers['content-type'] ?? '', /^application\/json/)

  const unsupportedMethod = await app.inject({ method: 'POST', url: '/student', headers: BROWSER_DOCUMENT_HEADERS, payload: {} })
  assert.equal(unsupportedMethod.statusCode, 404)
  assert.match(unsupportedMethod.headers['content-type'] ?? '', /^application\/json/)
})

test('a signed-out API call is refused without HTML', async () => {
  const server = await buildRehearsalTestServer()
  const { app } = server
  onTestFinished(() => server.closeRehearsalTestServer())

  const refused = await app.inject({ method: 'GET', url: '/api/rooms', headers: BROWSER_DOCUMENT_HEADERS })
  assert.equal(refused.statusCode, 401)
  assert.match(refused.headers['content-type'] ?? '', /^application\/json/)
})

test('a configured web client root without a build fails the boot', async () => {
  await assert.rejects(
    buildRehearsalTestServer({ webClientRoot: join(REHEARSAL_TEST_WEB_CLIENT_ROOT, 'missing-build') }),
    /WEB_CLIENT_ROOT has no index.html/,
  )
})
