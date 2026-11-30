import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { eq } from 'drizzle-orm'
import { onTestFinished, test } from 'vitest'
import {
  decodeAvatarGlb,
  readAvatarAccessor,
} from '../../scripts/avatar-viseme-transfer.mjs'
import { avatarAssets } from '../../src/db/domain.schema'
import { buildRehearsalTestServer } from '../helpers/rehearsal-test-server'
import {
  provisionRehearsalCatalog,
  REHEARSAL_AVATAR_CATALOG_SEEDS,
  REHEARSAL_BACKGROUND_CATALOG_SEEDS,
} from '../../src/modules/rehearsal-assets/rehearsal-catalog.repository'

test('approved rehearsal assets exist under the canonical Fastify asset tree', () => {
  assert.ok(REHEARSAL_AVATAR_CATALOG_SEEDS.length > 0)
  assert.ok(REHEARSAL_BACKGROUND_CATALOG_SEEDS.length > 0)
  for (const asset of [
    ...REHEARSAL_AVATAR_CATALOG_SEEDS,
    ...REHEARSAL_BACKGROUND_CATALOG_SEEDS,
  ]) {
    const path = asset.path
    assert.equal(
      existsSync(
        new URL(
          `../../public/${path.replace('/assets/', '')}`,
          import.meta.url,
        ),
      ),
      true,
      path,
    )
  }
})

test('every approved rehearsal avatar exposes the visemes required by lipsync', () => {
  const requiredVisemes = [
    'viseme_sil',
    'viseme_PP',
    'viseme_FF',
    'viseme_TH',
    'viseme_DD',
    'viseme_kk',
    'viseme_CH',
    'viseme_SS',
    'viseme_nn',
    'viseme_RR',
    'viseme_aa',
    'viseme_E',
    'viseme_I',
    'viseme_O',
    'viseme_U',
  ]

  for (const avatar of REHEARSAL_AVATAR_CATALOG_SEEDS) {
    const file = readFileSync(
      new URL(`../../public/${avatar.path}`, import.meta.url),
    )
    const document = decodeAvatarGlb(file)
    const speechMesh = document.json.meshes.find((mesh) => {
      if (!['Wolf3D_Head', 'Wolf3D_Avatar'].includes(mesh.name)) return false
      if (
        !requiredVisemes.every((viseme) =>
          mesh.extras?.targetNames?.includes(viseme),
        )
      )
        return false
      const openIndex = mesh.extras?.targetNames?.indexOf('viseme_aa')
      return (
        openIndex !== undefined &&
        mesh.primitives.some((primitive) => {
          const target = primitive.targets?.[openIndex]
          return (
            target?.POSITION !== undefined &&
            readAvatarAccessor(document, target.POSITION).some(
              (value) => Math.abs(value) > 1e-8,
            )
          )
        })
      )
    })
    assert.ok(speechMesh, `${avatar.path} has no speech mesh`)
    assert.ok(speechMesh.extras?.targetNames)
    const targetNames = speechMesh.extras.targetNames
    for (const primitive of speechMesh.primitives) {
      assert.ok(primitive.targets)
      assert.equal(primitive.targets.length, targetNames.length)
      for (const viseme of requiredVisemes) {
        const target = primitive.targets[targetNames.indexOf(viseme)]
        const deltas = readAvatarAccessor(document, target.POSITION)
        assert.equal(
          deltas.length,
          document.json.accessors[primitive.attributes.POSITION].count * 3,
        )
        if (viseme !== 'viseme_sil')
          assert.ok(
            deltas.some((value) => Math.abs(value) > 1e-8),
            `${viseme} has no speech deformation`,
          )
      }
    }
  }
})

test('re-provisioning restores renamed avatar text without touching availability', async () => {
  const server = await buildRehearsalTestServer()
  onTestFinished(() => server.closeRehearsalTestServer())
  const mediaRoot = await mkdtemp(join(tmpdir(), 'rehearsal-catalog-'))
  onTestFinished(() => rm(mediaRoot, { recursive: true, force: true }))
  const [seed] = REHEARSAL_AVATAR_CATALOG_SEEDS
  await server.app.db
    .update(avatarAssets)
    .set({ label: 'Old name', description: 'Old text', enabled: false })
    .where(eq(avatarAssets.id, seed.id))
    .run()

  await provisionRehearsalCatalog(server.app.db, mediaRoot)

  const stored = await server.app.db
    .select()
    .from(avatarAssets)
    .where(eq(avatarAssets.id, seed.id))
    .get()
  assert.equal(stored?.label, seed.label)
  assert.equal(stored?.description, seed.description)
  assert.equal(stored?.enabled, false)
})
