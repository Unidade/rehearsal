// Validates the effective production Compose configuration: the base file
// merged with deploy/compose.production.yaml, after interpolation. Run it as
// `pnpm compose:production:check`. The merged configuration contains decrypted
// credentials, so it is only inspected here and never printed.
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { pathToFileURL } from 'node:url'

const PRODUCTION_COMPOSE_FILES = ['compose.rehearsal.yaml', 'deploy/compose.production.yaml']

/** Everything the production stack may publish on the host; nothing else is reachable from outside. */
export const PRODUCTION_PUBLISHED_PORTS = {
  proxy: ['80/tcp', '443/tcp'],
  livekit: ['7881/tcp', '7882/udp'],
}

const PRODUCTION_SERVICES = ['proxy', 'api', 'agent', 'livekit']

function describePublishedPort(port) {
  return `${port.published ?? port.target}/${port.protocol ?? 'tcp'}`
}

function readUrl(value) {
  try {
    return new URL(value)
  } catch {
    return null
  }
}

/** Returns one message per violated production rule; an empty list means the configuration passes. */
export function findProductionComposeViolations(config) {
  const violations = []
  const services = config.services ?? {}

  for (const name of PRODUCTION_SERVICES)
    if (!services[name]) violations.push(`service ${name} is missing`)

  for (const [name, service] of Object.entries(services)) {
    const published = (service.ports ?? []).map(describePublishedPort).sort()
    const allowed = [...(PRODUCTION_PUBLISHED_PORTS[name] ?? [])].sort()
    if (JSON.stringify(published) !== JSON.stringify(allowed))
      violations.push(`${name} publishes [${published.join(', ')}], expected [${allowed.join(', ')}]`)
    for (const port of service.ports ?? [])
      if (port.host_ip && port.host_ip !== '0.0.0.0' && port.host_ip !== '::')
        violations.push(`${name} binds ${describePublishedPort(port)} to ${port.host_ip} only`)

    if (!(service.cap_drop ?? []).includes('ALL')) violations.push(`${name} keeps default Linux capabilities`)
    if (!(service.security_opt ?? []).some((option) => /^no-new-privileges(:true)?$/.test(option)))
      violations.push(`${name} does not set no-new-privileges`)
    if (service.read_only !== true) violations.push(`${name} has a writable root filesystem`)
    if (service.privileged) violations.push(`${name} is privileged`)
    if (service.network_mode === 'host') violations.push(`${name} uses the host network`)
    if (!service.mem_limit) violations.push(`${name} has no memory limit`)
    if (!service.pids_limit) violations.push(`${name} has no PID limit`)
    if (!service.healthcheck || service.healthcheck.disable) violations.push(`${name} has no health check`)
    if (service.logging?.driver !== 'json-file' || !service.logging?.options?.['max-size'])
      violations.push(`${name} does not rotate its logs`)
    if (!service.restart || service.restart === 'no') violations.push(`${name} is never restarted`)
  }

  const api = services.api?.environment ?? {}
  const proxy = services.proxy?.environment ?? {}
  const publicUrl = readUrl(api.PUBLIC_URL)
  if (publicUrl?.protocol !== 'https:') violations.push('PUBLIC_URL must be an https:// origin')
  if (proxy.PUBLIC_URL !== api.PUBLIC_URL) violations.push('the proxy and the API disagree on PUBLIC_URL')
  const liveKitUrl = readUrl(api.LIVEKIT_URL)
  if (liveKitUrl?.protocol !== 'wss:') violations.push('LIVEKIT_URL must be a wss:// URL')
  if (liveKitUrl && liveKitUrl.hostname !== proxy.LIVEKIT_HOSTNAME)
    violations.push('LIVEKIT_HOSTNAME must be the host name in LIVEKIT_URL')
  if (publicUrl && liveKitUrl && publicUrl.hostname === liveKitUrl.hostname)
    violations.push('LiveKit needs its own host name: the application site serves the SPA at /')
  if (api.TRUST_PROXY !== '1') violations.push('the API must trust exactly the proxy hop (TRUST_PROXY=1)')
  if (String(api.AI_DEBUG) === 'true') violations.push('AI_DEBUG simulates Stakeholder replies and must be off')

  return violations
}

async function readProductionComposeConfig(composeArguments) {
  const { stdout } = await promisify(execFile)(
    'docker',
    ['compose', ...composeArguments, ...PRODUCTION_COMPOSE_FILES.flatMap((file) => ['-f', file]), 'config', '--format', 'json'],
    { maxBuffer: 16 * 1024 * 1024 },
  )
  return JSON.parse(stdout)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  let config
  try {
    // Extra arguments are Compose's own global options, such as --env-file.
    config = await readProductionComposeConfig(process.argv.slice(2))
  } catch (error) {
    // Compose's own message names a missing `${VAR:?}` value; it never contains the configuration.
    console.error(String(error.stderr ?? error.message).trim())
    process.exit(1)
  }
  const violations = findProductionComposeViolations(config)
  for (const violation of violations) console.error(`✗ ${violation}`)
  if (violations.length) process.exit(1)
  console.log('✓ production Compose configuration: published ports, hardening and origins')
}
