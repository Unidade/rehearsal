import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test } from 'vitest'
import {
  AVATAR_VISEME_REPORT_PATH,
  decodeAvatarGlb,
  fitAvatarFaceDeformationTransform,
  transformAvatarVisemeDeltas,
  transferAvatarOculusVisemes,
  validateAvatarVisemeTransfer,
} from '../../scripts/avatar-viseme-transfer.mjs'
import { validateAvatarVisemeGlbFormat } from '../../scripts/avatar-viseme-validation.mjs'

const avatarRepositoryRoot = new URL('../../../../', import.meta.url)
const avatarTransferReport = JSON.parse(
  readFileSync(AVATAR_VISEME_REPORT_PATH, 'utf8'),
)
const avatarDonorBytes = readFileSync(
  new URL(avatarTransferReport.donor, avatarRepositoryRoot),
)

for (const asset of avatarTransferReport.assets) {
  test(`transferred avatar preserves original data and exposes aligned, valid speech morphs: ${asset.output}`, async () => {
    const original = readFileSync(new URL(asset.source, avatarRepositoryRoot))
    const transferred = readFileSync(
      new URL(asset.output, avatarRepositoryRoot),
    )
    assert.equal(
      createHash('sha256').update(original).digest('hex'),
      asset.sourceSha256,
    )
    assert.equal(
      createHash('sha256').update(transferred).digest('hex'),
      asset.outputSha256,
    )
    assert.deepEqual(
      validateAvatarVisemeTransfer(original, transferred, avatarDonorBytes),
      asset.visemes,
    )
    await validateAvatarVisemeGlbFormat(original, transferred)
  })
}

test('avatar face alignment applies rotation and scale to deltas, excluding translation', () => {
  const donor = Float64Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 1, 1, 1])
  const target = donor.map((_, index) => {
    const vertex = Math.floor(index / 3) * 3
    return index % 3 === 0
      ? -donor[vertex + 1] + 7
      : index % 3 === 1
        ? donor[vertex] + 8
        : donor[vertex + 2] + 9
  })
  const alignment = fitAvatarFaceDeformationTransform(donor, target)
  assert.ok(alignment.alignmentRootMeanSquare < 1e-10)
  const deltas = transformAvatarVisemeDeltas(
    Float64Array.from([0.01, 0.02, 0.03]),
    alignment.linear,
  )
  assert.ok(Math.abs(deltas[0] + 0.02) < 1e-8)
  assert.ok(Math.abs(deltas[1] - 0.01) < 1e-8)
  assert.ok(Math.abs(deltas[2] - 0.03) < 1e-8)
  assert.throws(
    () =>
      fitAvatarFaceDeformationTransform(
        donor,
        donor.map((value, index) => (index % 3 === 0 ? -value : value)),
      ),
    /reflection/,
  )
})

test('avatar transfer rejects existing visemes instead of duplicating targets', () => {
  assert.throws(
    () => transferAvatarOculusVisemes(avatarDonorBytes, avatarDonorBytes),
    /already contains visemes/,
  )
})

test('avatar transfer rejects mismatched vertex correspondence', () => {
  const source = readFileSync(
    new URL(avatarTransferReport.assets[0].source, avatarRepositoryRoot),
  )
  const decoded = decodeAvatarGlb(source)
  const head = decoded.json.meshes.find((mesh) => mesh.name === 'Wolf3D_Head')
  assert.ok(head)
  const accessor =
    decoded.json.accessors[head.primitives[0].attributes.TEXCOORD_0]
  assert.ok(accessor.bufferView !== undefined)
  const view = decoded.json.bufferViews[accessor.bufferView]
  decoded.binary.writeFloatLE(
    0.123456,
    (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0),
  )
  assert.throws(
    () => transferAvatarOculusVisemes(source, avatarDonorBytes),
    /UV vertex correspondence differs/,
  )
})
