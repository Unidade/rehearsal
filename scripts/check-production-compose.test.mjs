// Run with: node --test scripts/check-production-compose.test.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { findProductionComposeViolations } from './check-production-compose.mjs'

function hardenedService(overrides = {}) {
  return {
    cap_drop: ['ALL'],
    security_opt: ['no-new-privileges:true'],
    read_only: true,
    mem_limit: '1073741824',
    pids_limit: 256,
    restart: 'unless-stopped',
    healthcheck: { test: ['CMD', 'true'] },
    logging: { driver: 'json-file', options: { 'max-size': '10m', 'max-file': '5' } },
    ...overrides,
  }
}

/** The shape `docker compose config --format json` gives for a passing production stack. */
function passingProductionConfig() {
  return {
    services: {
      proxy: hardenedService({
        cap_add: ['NET_BIND_SERVICE'],
        ports: [
          { mode: 'ingress', target: 80, published: '80', protocol: 'tcp' },
          { mode: 'ingress', target: 443, published: '443', protocol: 'tcp' },
        ],
        environment: {
          PUBLIC_URL: 'https://rehearsal.example.test',
          LIVEKIT_HOSTNAME: 'livekit.example.test',
          REHEARSAL_TLS: 'internal',
        },
      }),
      api: hardenedService({
        environment: {
          PUBLIC_URL: 'https://rehearsal.example.test',
          LIVEKIT_URL: 'wss://livekit.example.test',
          TRUST_PROXY: '1',
          AI_DEBUG: 'false',
        },
      }),
      agent: hardenedService(),
      livekit: hardenedService({
        ports: [
          { mode: 'ingress', target: 7881, published: '7881', protocol: 'tcp' },
          { mode: 'ingress', target: 7882, published: '7882', protocol: 'udp' },
        ],
      }),
    },
  }
}

test('the production stack publishes only the proxy and LiveKit media', () => {
  assert.deepEqual(findProductionComposeViolations(passingProductionConfig()), [])
})

test('a development port left on the API or LiveKit signalling is refused', () => {
  const config = passingProductionConfig()
  config.services.api.ports = [{ target: 3001, published: '3001', protocol: 'tcp' }]
  config.services.livekit.ports.push({ target: 7880, published: '7880', protocol: 'tcp' })
  config.services.agent.ports = [{ target: 8081, published: '8081', protocol: 'tcp' }]
  assert.deepEqual(findProductionComposeViolations(config), [
    'api publishes [3001/tcp], expected []',
    'agent publishes [8081/tcp], expected []',
    'livekit publishes [7880/tcp, 7881/tcp, 7882/udp], expected [7881/tcp, 7882/udp]',
  ])
})

test('every service must keep its hardening', () => {
  const config = passingProductionConfig()
  Object.assign(config.services.agent, {
    cap_drop: [],
    security_opt: [],
    read_only: false,
    mem_limit: undefined,
    pids_limit: undefined,
    logging: undefined,
    healthcheck: { disable: true },
    restart: 'no',
  })
  config.services.api.privileged = true
  assert.deepEqual(findProductionComposeViolations(config), [
    'api is privileged',
    'agent keeps default Linux capabilities',
    'agent does not set no-new-privileges',
    'agent has a writable root filesystem',
    'agent has no memory limit',
    'agent has no PID limit',
    'agent has no health check',
    'agent does not rotate its logs',
    'agent is never restarted',
  ])
})

test('origins must be secure, consistent and on separate hosts', () => {
  const config = passingProductionConfig()
  config.services.api.environment = {
    PUBLIC_URL: 'http://rehearsal.example.test',
    LIVEKIT_URL: 'ws://rehearsal.example.test',
    TRUST_PROXY: undefined,
    AI_DEBUG: 'true',
  }
  assert.deepEqual(findProductionComposeViolations(config), [
    'PUBLIC_URL must be an https:// origin',
    'the proxy and the API disagree on PUBLIC_URL',
    'LIVEKIT_URL must be a wss:// URL',
    'LIVEKIT_HOSTNAME must be the host name in LIVEKIT_URL',
    'LiveKit needs its own host name: the application site serves the SPA at /',
    'the API must trust exactly the proxy hop (TRUST_PROXY=1)',
    'AI_DEBUG simulates Stakeholder replies and must be off',
  ])
})

test('a missing service is reported', () => {
  const config = passingProductionConfig()
  delete config.services.proxy
  assert.ok(findProductionComposeViolations(config).includes('service proxy is missing'))
})
