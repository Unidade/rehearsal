/**
 * The Agent worker's environment.
 *
 * Split by when each variable is actually needed. The LiveKit credentials are
 * what lets the worker register at all, so a missing one is fatal at startup.
 * The provider keys are read per session, when a Rehearsal is dispatched — so a
 * worker missing one still starts, registers, and reports the problem against
 * the job that needed it rather than taking the whole process down at boot.
 *
 * Either way the failure names the variable and what it is for. Without this a
 * missing key surfaces as whatever the provider SDK throws — `apiKey is
 * required`, with no clue which of three providers meant it.
 */

interface RequiredVariable {
  name: string
  purpose: string
}

/** Read by the Agents CLI itself. Nothing works without these. */
const STARTUP_VARIABLES: readonly RequiredVariable[] = [
  { name: 'LIVEKIT_URL', purpose: 'LiveKit server the worker registers with' },
  { name: 'LIVEKIT_API_KEY', purpose: 'LiveKit credentials' },
  { name: 'LIVEKIT_API_SECRET', purpose: 'LiveKit credentials' },
]

/** The API reads the same DeepSeek key under the same name for typed replies. */
export const DEEPSEEK_API_KEY_VARIABLE = 'DEEPSEEK_API_KEY'

/** Read by the plugins, once a session is being built for a dispatched job. */
const SESSION_VARIABLES: readonly RequiredVariable[] = [
  { name: 'DEEPGRAM_API_KEY', purpose: 'speech-to-text (@livekit/agents-plugin-deepgram)' },
  { name: 'FISH_API_KEY', purpose: 'text-to-speech (@livekit/agents-plugin-fishaudio)' },
  { name: DEEPSEEK_API_KEY_VARIABLE, purpose: 'stakeholder replies (DeepSeek through @livekit/agents-plugin-openai)' },
]


/** Where the Agent reads its session context and writes every transcript turn. */
export const REHEARSAL_API_URL = process.env.REHEARSAL_API_URL ?? 'http://localhost:3001'

function findMissing(variables: readonly RequiredVariable[]) {
  return variables.filter(({ name }) => !process.env[name]?.trim())
}

function describe(missing: readonly RequiredVariable[]) {
  return missing.map(({ name, purpose }) => `  ${name} — ${purpose}`).join('\n')
}

/** Fatal: called before the worker starts. */
export function assertLiveAgentStartupEnvironment() {
  const missing = findMissing(STARTUP_VARIABLES)
  if (missing.length === 0) return

  throw new Error(
    `The live agent worker cannot start without:\n${describe(missing)}\n\n` +
      'LIVEKIT_URL belongs in apps/agent/.env; the credentials in the root .env (see each Dotenv.toml).',
  )
}

/**
 * Non-fatal: called when a job arrives. Returns a message to log and refuse the
 * job with, or null when the pipeline is fully configured.
 */
export function findLiveAgentSessionEnvironmentGap(): string | null {
  const missing = findMissing(SESSION_VARIABLES)
  if (missing.length === 0) return null

  return `the speech pipeline is not configured:\n${describe(missing)}`
}
