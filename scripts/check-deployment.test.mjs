// Run with: node --test scripts/check-deployment.test.mjs
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { requireSecureRemoteOrigins, findSpaEntryModulePath, resolveDeploymentOrigins } from './check-deployment.mjs'

const repositoryRoot = new URL('../', import.meta.url)

test('the argument overrides PUBLIC_URL and only the origin is probed', () => {
  assert.deepEqual(
    resolveDeploymentOrigins('https://rehearsal.example/some/path', {
      PUBLIC_URL: 'http://localhost:3001',
      LIVEKIT_URL: 'wss://livekit.example/rtc',
    }),
    { applicationOrigin: 'https://rehearsal.example', livekitOrigin: 'https://livekit.example' },
  )
})

test('PUBLIC_URL is used when no argument is given', () => {
  assert.equal(
    resolveDeploymentOrigins(undefined, {
      PUBLIC_URL: 'http://localhost:3001',
      LIVEKIT_URL: 'ws://localhost:7880',
    }).applicationOrigin,
    'http://localhost:3001',
  )
})

test('a missing PUBLIC_URL is reported by name instead of crashing', () => {
  assert.throws(
    () => resolveDeploymentOrigins(undefined, { LIVEKIT_URL: 'ws://localhost:7880' }),
    /PUBLIC_URL/,
  )
})

test('a missing LIVEKIT_URL is reported by name', () => {
  assert.throws(
    () => resolveDeploymentOrigins(undefined, { PUBLIC_URL: 'http://localhost:3001' }),
    /LIVEKIT_URL/,
  )
})

test('LiveKit URLs map to HTTP origins and keep TLS when configured', () => {
  const origins = (livekitUrl) =>
    resolveDeploymentOrigins(undefined, {
      PUBLIC_URL: 'http://localhost:3001',
      LIVEKIT_URL: livekitUrl,
    }).livekitOrigin

  assert.equal(origins('ws://localhost:7880'), 'http://localhost:7880')
  assert.equal(origins('wss://livekit.example'), 'https://livekit.example')
  assert.equal(origins('https://livekit.example'), 'https://livekit.example')
})

test('non-HTTP application and LiveKit schemes are rejected', () => {
  assert.throws(
    () =>
      resolveDeploymentOrigins('ftp://rehearsal.example', {
        LIVEKIT_URL: 'ws://localhost:7880',
      }),
    /http or https/,
  )
  assert.throws(
    () =>
      resolveDeploymentOrigins(undefined, {
        PUBLIC_URL: 'http://localhost:3001',
        LIVEKIT_URL: 'rtmp://livekit.example',
      }),
    /ws, wss, http, or https/,
  )
})

test('the SPA entry module is the first /static/ script', () => {
  const html =
    '<!doctype html><script src="/vendor.js"></script>' +
    '<script type="module" crossorigin src="/static/assets/index-abc.js"></script>'
  assert.equal(findSpaEntryModulePath(html), '/static/assets/index-abc.js')
  assert.equal(findSpaEntryModulePath('<script src="/vendor.js"></script>'), undefined)
})

test('the published ports are the ones the stack has always used', async () => {
  const compose = await readFile(new URL('compose.rehearsal.yaml', repositoryRoot), 'utf8')
  const published = [...compose.matchAll(/^\s+- (\d+:\d+(?:\/udp)?)$/gm)].map((match) => match[1])
  assert.deepEqual(published, ['7880:7880', '7881:7881', '7882:7882/udp', '3001:3001'])
})

test('the agent publishes no port and reports health on its internal SDK server', async () => {
  const compose = await readFile(new URL('compose.rehearsal.yaml', repositoryRoot), 'utf8')
  const agentBlock = compose.slice(compose.indexOf('  agent:'), compose.indexOf('\nvolumes:'))
  assert.doesNotMatch(agentBlock, /^\s+ports:/m)
  assert.match(agentBlock, /127\.0\.0\.1:8081\//)
  assert.match(agentBlock, /stop_grace_period: 30s/)
})

test('the API stop budget leaves room for close-with-grace before SIGKILL', async () => {
  const compose = await readFile(new URL('compose.rehearsal.yaml', repositoryRoot), 'utf8')
  const apiBlock = compose.slice(compose.indexOf('  api:'), compose.indexOf('  # The voice worker'))
  const grace = Number(apiBlock.match(/stop_grace_period: (\d+)s/)?.[1])
  const closeWithGraceDelaySeconds = 10
  assert.ok(grace >= closeWithGraceDelaySeconds + 5, `stop_grace_period ${grace}s is too short`)
})

test('the launcher scripts keep dotenvx ahead of Compose and the check', async () => {
  const packageJson = JSON.parse(await readFile(new URL('package.json', repositoryRoot), 'utf8'))
  assert.match(packageJson.scripts.compose, /^dotenvx run .*docker compose -f compose\.rehearsal\.yaml$/)
  assert.match(packageJson.scripts['deploy:check'], /dotenvx run .* node scripts\/check-deployment\.mjs$/)
})

test('remote microphones require secure application and signalling origins', () => {
  const check = (applicationOrigin, livekitOrigin) => requireSecureRemoteOrigins({ applicationOrigin, livekitOrigin })
  assert.throws(() => check('http://remote.example', 'https://media.example'), /HTTPS/)
  assert.throws(() => check('https://remote.example', 'http://media.example'), /WSS/)
  check('http://localhost', 'http://127.0.0.1')
  check('https://remote.example', 'https://media.example')
})
