// Run outside the containers so a healthy process with no published port fails.
import assert from 'node:assert/strict'

const origin = new URL(process.argv[2] ?? process.env.PUBLIC_URL).origin
const livekit = new URL(process.env.LIVEKIT_URL)
livekit.protocol = livekit.protocol === 'wss:' ? 'https:' : 'http:'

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

await Promise.all([
  checkDeploymentResource(`API and database at ${origin}`, async () => {
    const response = await getDeploymentResource(new URL('/api/health', origin), 'application/json')
    const health = await response.json()
    assert.ok(health.ok === true && health.database === 'up', 'Database unavailable')
  }),
  checkDeploymentResource(`SPA and entry module at ${origin}`, async () => {
    const page = await getDeploymentResource(origin, 'text/html')
    const entry = (await page.text()).match(/<script\b[^>]*\bsrc="(\/static\/[^"]+\.js)"/)?.[1]
    assert.ok(entry, 'Missing SPA entry module')
    const chunk = await getDeploymentResource(new URL(entry, origin), 'text/javascript')
    assert.match(chunk.headers.get('content-type') ?? '', /javascript/)
    assert.ok((await chunk.text()).length > 0, 'Empty entry module')
  }),
  checkDeploymentResource(`LiveKit HTTP at ${livekit.origin}`, async () => {
    const response = await getDeploymentResource(livekit, 'text/plain')
    assert.ok((await response.text()).trim() === 'OK', 'Unexpected LiveKit response')
  }),
])
