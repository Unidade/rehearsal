// Run outside the containers so a healthy process with no published port fails.
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'

const LIVEKIT_HTTP_PROTOCOL_BY_URL_PROTOCOL = {
  'ws:': 'http:',
  'wss:': 'https:',
  'http:': 'http:',
  'https:': 'https:',
}

function parseDeploymentUrl(value, label) {
  try {
    const url = new URL(value)
    if (url.username || url.password) throw new Error()
    return url
  } catch {
    throw new Error(`${label} must be an absolute URL without credentials`)
  }
}

/**
 * The two origins a deployment check probes. The application origin comes from
 * the argument, else PUBLIC_URL. LiveKit's browser URL is mapped to its HTTP
 * origin, keeping TLS when the configured URL uses it.
 */
export function resolveDeploymentOrigins(argument, environment) {
  const applicationUrl = argument ?? environment.PUBLIC_URL
  if (!applicationUrl) {
    throw new Error('set PUBLIC_URL or pass the application origin as an argument')
  }
  if (!environment.LIVEKIT_URL) {
    throw new Error('set LIVEKIT_URL to the browser-facing LiveKit URL')
  }

  const application = parseDeploymentUrl(applicationUrl, 'application URL')
  if (application.protocol !== 'http:' && application.protocol !== 'https:') {
    throw new Error(`application URL must use http or https`)
  }

  const livekit = parseDeploymentUrl(environment.LIVEKIT_URL, 'LIVEKIT_URL')
  const livekitHttpProtocol = LIVEKIT_HTTP_PROTOCOL_BY_URL_PROTOCOL[livekit.protocol]
  if (!livekitHttpProtocol) {
    throw new Error(`LIVEKIT_URL must use ws, wss, http, or https`)
  }
  livekit.protocol = livekitHttpProtocol

  return { applicationOrigin: application.origin, livekitOrigin: livekit.origin }
}

/** The hashed entry module the SPA document loads from the same origin's /static/. */
export function findSpaEntryModulePath(html) {
  return html.match(/<script\b[^>]*\bsrc="(\/static\/[^"]+\.js)"/)?.[1]
}

async function getDeploymentResource(url, accept) {
  const response = await fetch(url, {
    headers: { accept },
    redirect: 'error',
    signal: AbortSignal.timeout(10_000),
  })
  assert.equal(response.status, 200, `HTTP ${response.status}`)
  return response
}

async function checkDeploymentResource(name, probe) {
  try {
    await probe()
    console.log(`PASS ${name}`)
  } catch (error) {
    console.error(`FAIL ${name} — ${error.cause?.code ?? error.message}`)
    process.exitCode = 1
  }
}

async function runDeploymentProbes({ applicationOrigin, livekitOrigin }) {
  await Promise.all([
    checkDeploymentResource(`API and database at ${applicationOrigin}`, async () => {
      const response = await getDeploymentResource(
        new URL('/api/health', applicationOrigin),
        'application/json',
      )
      const health = await response.json()
      assert.ok(health.ok === true && health.database === 'up', 'Database unavailable')
    }),
    checkDeploymentResource(`SPA and entry module at ${applicationOrigin}`, async () => {
      const page = await getDeploymentResource(new URL('/', applicationOrigin), 'text/html')
      const entry = findSpaEntryModulePath(await page.text())
      assert.ok(entry, 'Missing SPA entry module')
      const chunk = await getDeploymentResource(new URL(entry, applicationOrigin), 'text/javascript')
      assert.match(chunk.headers.get('content-type') ?? '', /javascript/)
      assert.ok((await chunk.text()).length > 0, 'Empty entry module')
    }),
    checkDeploymentResource(`LiveKit HTTP at ${livekitOrigin}`, async () => {
      const response = await getDeploymentResource(new URL('/', livekitOrigin), 'text/plain')
      assert.ok((await response.text()).trim() === 'OK', 'Unexpected LiveKit response')
    }),
  ])
}

export function requireSecureRemoteOrigins({applicationOrigin, livekitOrigin}) {
  const local = (origin) => ['localhost', '127.0.0.1', '[::1]'].includes(new URL(origin).hostname)
  if (!local(applicationOrigin) && !applicationOrigin.startsWith('https:'))
    throw new Error('remote microphone access requires HTTPS')
  if ((!local(livekitOrigin) || applicationOrigin.startsWith('https:')) && !livekitOrigin.startsWith('https:'))
    throw new Error('remote signalling requires WSS')
}

async function checkWorker(project) {
  if (!/^[a-z0-9][a-z0-9_-]*$/.test(project)) throw new Error('invalid Compose project')
  try {
    await promisify(execFile)('pnpm', [
      'compose', '-p', project, 'exec', '-T', 'agent', 'node', '-e',
      "fetch('http://127.0.0.1:8081/').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))",
    ], { timeout: 15000 })
  } catch {
    throw new Error('check pnpm compose ps, worker registration and the LiveKit service')
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [application, livekit, project] = process.argv.slice(2)
    const origins = resolveDeploymentOrigins(application, {PUBLIC_URL: process.env.PUBLIC_URL, LIVEKIT_URL: livekit ?? process.env.LIVEKIT_URL})
    requireSecureRemoteOrigins(origins)
    await runDeploymentProbes(origins)
    if (project) await checkDeploymentResource('Agent registration', () => checkWorker(project))
    else console.log('SKIP Agent registration. Supply application origin, LiveKit URL and local Compose project to probe the worker.')
    console.log('Provider authentication, WebRTC media and Evidence writes require a conversation smoke test.')
  } catch (error) {
    console.error(`FAIL configuration — ${error.message}`)
    process.exitCode = 1
  }
}
