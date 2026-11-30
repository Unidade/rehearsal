import { findPackageJSON } from 'node:module';
import { readFileSync } from 'node:fs';

/** The packages whose versions decide how a recorded pipeline actually runs. */
const LIVE_AGENT_RUNTIME_PACKAGES = [
  '@livekit/agents',
  '@livekit/agents-plugin-deepgram',
  '@livekit/agents-plugin-fishaudio',
  '@livekit/agents-plugin-openai',
  '@livekit/agents-plugin-silero',
  '@livekit/rtc-node',
] as const;

function readInstalledPackageVersion(packageName: string) {
  const packageJsonPath = findPackageJSON(packageName, import.meta.url);
  if (!packageJsonPath) return null;
  const { version } = JSON.parse(readFileSync(packageJsonPath, 'utf8')) as { version?: unknown };
  return typeof version === 'string' ? version : null;
}

/** Installed versions as resolved from this worker, plus the Node runtime. */
export function readLiveAgentRuntimePackages() {
  const packages: Record<string, string> = { node: process.versions.node };
  for (const packageName of LIVE_AGENT_RUNTIME_PACKAGES) {
    const version = readInstalledPackageVersion(packageName);
    if (version) packages[packageName] = version;
  }
  return packages;
}
