import assert from 'node:assert/strict'
import { afterEach, onTestFinished, test } from 'vitest'
import { StatusCodes } from 'http-status-codes'
import { isApiDocumentationServed } from '../../src/app'
import {
  REHEARSAL_PERMISSIONS_POLICY,
  resolveLiveKitBrowserConnectSources,
} from '../../src/transport/http-security-headers'
import { buildRehearsalTestServer } from '../helpers/rehearsal-test-server'

afterEach(() => {
  delete process.env.API_DOCUMENTATION_ENABLED
})

async function buildSecurityHeaderTestServer() {
  const server = await buildRehearsalTestServer()
  onTestFinished(() => server.closeRehearsalTestServer())
  return server.app
}

function parseContentSecurityPolicy(header: string | undefined) {
  assert.ok(header, 'Content-Security-Policy is set')
  return new Map(
    header.split(';').map((directive) => {
      const [name, ...sources] = directive.trim().split(/\s+/)
      return [name, sources] as const
    }),
  )
}

test('the SPA document, its chunks and API answers carry the security headers', async () => {
  const app = await buildSecurityHeaderTestServer()
  const responses = [
    await app.inject({ method: 'GET', url: '/', headers: { accept: 'text/html' } }),
    await app.inject({ method: 'GET', url: '/api/health' }),
    await app.inject({ method: 'GET', url: '/api/rooms' }),
  ]
  for (const response of responses) {
    const policy = parseContentSecurityPolicy(response.headers['content-security-policy'] as string)
    assert.deepEqual(policy.get('default-src'), ["'self'"])
    assert.deepEqual(policy.get('script-src'), ["'self'", "'wasm-unsafe-eval'"])
    assert.deepEqual(policy.get('frame-ancestors'), ["'none'"])
    assert.deepEqual(policy.get('object-src'), ["'none'"])
    assert.ok(policy.get('img-src')?.includes('blob:'), 'three.js textures load from blob URLs')
    assert.ok(policy.get('media-src')?.includes('blob:'), 'voice previews play from blob URLs')
    assert.ok(policy.get('worker-src')?.includes('blob:'))
    assert.equal(response.headers['permissions-policy'], REHEARSAL_PERMISSIONS_POLICY)
    assert.equal(response.headers['x-frame-options'], 'DENY')
    assert.equal(response.headers['x-content-type-options'], 'nosniff')
    assert.equal(response.headers['referrer-policy'], 'no-referrer')
    assert.equal(response.headers['strict-transport-security'], 'max-age=31536000')
    assert.equal(response.headers['access-control-allow-origin'], undefined, 'no CORS')
  }
})

test('the microphone is allowed for this origin only', () => {
  assert.match(REHEARSAL_PERMISSIONS_POLICY, /(^|, )microphone=\(self\)/)
  assert.match(REHEARSAL_PERMISSIONS_POLICY, /camera=\(\)/)
})

test('LiveKit signalling and its HTTP validation share one allowed origin', () => {
  assert.deepEqual(resolveLiveKitBrowserConnectSources('wss://livekit.example.edu'), [
    'wss://livekit.example.edu',
    'https://livekit.example.edu',
  ])
  assert.deepEqual(resolveLiveKitBrowserConnectSources('ws://localhost:7880/'), [
    'ws://localhost:7880',
    'http://localhost:7880',
  ])
  assert.deepEqual(resolveLiveKitBrowserConnectSources(undefined), [])
})

test('API documentation is served outside production and can be switched off', async () => {
  assert.equal(isApiDocumentationServed(undefined), process.env.NODE_ENV !== 'production')
  assert.equal(isApiDocumentationServed(true), true)
  assert.equal(isApiDocumentationServed(false), false)

  const served = await buildSecurityHeaderTestServer()
  assert.equal((await served.inject({ method: 'GET', url: '/documentation/json' })).statusCode, StatusCodes.OK)

  process.env.API_DOCUMENTATION_ENABLED = 'false'
  const hidden = await buildSecurityHeaderTestServer()
  assert.equal((await hidden.inject({ method: 'GET', url: '/documentation/json' })).statusCode, StatusCodes.NOT_FOUND)
  assert.equal(
    (await hidden.inject({ method: 'GET', url: '/documentation', headers: { accept: 'text/html' } })).statusCode,
    StatusCodes.NOT_FOUND,
  )
  // The OpenAPI document is still generated for tooling.
  assert.ok(hidden.swagger().paths?.['/api/health'])
})
