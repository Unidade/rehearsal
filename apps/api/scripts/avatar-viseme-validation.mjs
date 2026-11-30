import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import validator from 'gltf-validator'
import { AVATAR_VISEME_REPORT_PATH } from './avatar-viseme-transfer.mjs'

export async function validateAvatarVisemeGlbFormat(
  originalBytes,
  transferredBytes,
) {
  const options = { maxIssues: 0 }
  const original = await validator.validateBytes(
    new Uint8Array(originalBytes),
    options,
  )
  const transferred = await validator.validateBytes(
    new Uint8Array(transferredBytes),
    options,
  )
  assert.equal(
    transferred.issues.numErrors,
    0,
    'Transferred GLB has glTF validation errors',
  )
  const originalIssues = new Set(
    original.issues.messages.map(
      (message) => `${message.code}:${message.pointer}`,
    ),
  )
  const introducedIssues = transferred.issues.messages.filter(
    (message) => !originalIssues.has(`${message.code}:${message.pointer}`),
  )
  assert.deepEqual(
    introducedIssues,
    [],
    'Transfer introduced glTF validation issues',
  )
  return {
    errors: transferred.issues.numErrors,
    warnings: transferred.issues.numWarnings,
    inheritedWarningCodes: [
      ...new Set(
        transferred.issues.messages
          .filter((message) => message.severity === 1)
          .map((message) => message.code),
      ),
    ],
    introducedIssues: [],
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const transferReport = JSON.parse(
    await readFile(AVATAR_VISEME_REPORT_PATH, 'utf8'),
  )
  const root = new URL('../../../', import.meta.url)
  const assets = []
  for (const asset of transferReport.assets) {
    const [original, transferred] = await Promise.all([
      readFile(new URL(asset.source, root)),
      readFile(new URL(asset.output, root)),
    ])
    assets.push({
      file: asset.output,
      ...(await validateAvatarVisemeGlbFormat(original, transferred)),
    })
  }
  const report = {
    validator: 'Khronos glTF Validator',
    version: validator.version(),
    assets,
  }
  await writeFile(
    new URL('format-report.json', AVATAR_VISEME_REPORT_PATH),
    `${JSON.stringify(report, null, 2)}\n`,
  )
  console.log(
    `Validated ${assets.length} GLBs: zero glTF errors, zero introduced warnings.`,
  )
}
