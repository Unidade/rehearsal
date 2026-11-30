import { runDatabaseWriteTransaction } from '../../db/database.js'
import type { RehearsalAvatarVisemeValidation } from './rehearsal-asset-specification.js'
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { and, eq, ne } from 'drizzle-orm'
import { Result } from 'better-result'
import { z } from 'zod'
import { LiveAgentSpeechPipelineSchema } from '@rehearsal/shared/contracts/live-agent'
import type { AppDatabase, AppDatabaseTransaction } from '../../db/database.js'
import {
  avatarAssets,
  avatarAssetVersions,
  backgroundAssets,
  backgroundAssetVersions,
  mediaObjects,
  speechProfiles,
  speechProfileVersions,
} from '../../db/domain.schema.js'
import { getVoiceProfiles } from '../live-agent/voice-profiles.js'
import { LiveAgentVoiceProfileUnknownError } from '../live-agent/live-agent-error.js'

export const REHEARSAL_AVATAR_CATALOG_SEEDS = [
  {
    id: 'stakeholder-01',
    version: 1,
    label: 'Camisa azul e óculos',
    path: 'rehearsal/avatars/avatar1.glb',
    description:
      'Cabelo castanho curto, óculos finos e camisa azul-clara.',
    gender: 'male',
  },
  {
    id: 'stakeholder-02',
    version: 1,
    label: 'Cabelo cacheado, óculos e suéter preto',
    path: 'rehearsal/avatars/avatar2highquality-oc.glb',
    description:
      'Cabelo cacheado castanho-avermelhado, óculos redondos e suéter preto; modelo mais detalhado, que carrega um pouco mais devagar.',
    gender: 'male',
  },
  {
    id: 'avatar-001-formal-masculino',
    version: 1,
    label: 'Terno cinza e gravata vinho',
    path: 'rehearsal/avatars/001-formal-masculino-visemes.glb',
    description:
      'Cabelo preto curto e terno cinza com gravata vinho.',
    gender: 'male',
  },
  {
    id: 'avatar-002-formal-masculino',
    version: 1,
    label: 'Camisa estampada e gravata preta',
    path: 'rehearsal/avatars/002-formal-masculino-visemes.glb',
    description:
      'Cabelo preto curto e camisa azul-clara com gravata preta.',
    gender: 'male',
  },
  {
    id: 'avatar-003-formal-masculino',
    version: 1,
    label: 'Blazer azul e gravata listrada',
    path: 'rehearsal/avatars/003-formal-masculino-visemes.glb',
    description:
      'Cabelo curto, pele escura, blazer azul e gravata listrada.',
    gender: 'male',
  },
  {
    id: 'avatar-004-formal-masculino',
    version: 1,
    label: 'Cabelo crespo e camisa branca',
    path: 'rehearsal/avatars/004-formal-masculino-visemes.glb',
    description:
      'Cabelo crespo curto, bigode fino e camisa branca.',
    gender: 'male',
  },
  {
    id: 'avatar-005-formal-masculino',
    version: 1,
    label: 'Loiro de camisa azul-escura',
    path: 'rehearsal/avatars/005-formal-masculino-visemes.glb',
    description:
      'Cabelo loiro penteado para trás e camisa azul-escura.',
    gender: 'male',
  },
  {
    id: 'avatar-006-formal-feminino',
    version: 1,
    label: 'Cabelo preto longo e camisa branca',
    path: 'rehearsal/avatars/006-formal-feminino-visemes.glb',
    description:
      'Cabelo preto longo e liso com camisa branca de colarinho.',
    gender: 'female',
  },
  {
    id: 'avatar-007-formal-feminino',
    version: 1,
    label: 'Cabelo cacheado e óculos',
    path: 'rehearsal/avatars/007-formal-feminino-visemes.glb',
    description:
      'Cachos castanho-avermelhados, óculos redondos e camisa escura.',
    gender: 'female',
  },
  {
    id: 'avatar-008-formal-feminino',
    version: 1,
    label: 'Ruiva de blazer e gravata',
    path: 'rehearsal/avatars/008-formal-feminino-visemes.glb',
    description:
      'Cabelo ruivo ondulado, blazer cinza e gravata vinho.',
    gender: 'female',
  },
  {
    id: 'avatar-009-formal-feminino',
    version: 1,
    label: 'Coque preto e camisa escura',
    path: 'rehearsal/avatars/009-formal-feminino-visemes.glb',
    description:
      'Cabelo preso em coque e camisa escura de colarinho.',
    gender: 'female',
  },
  {
    id: 'avatar-010-formal-feminino',
    version: 1,
    label: 'Loira de blazer e gravata',
    path: 'rehearsal/avatars/010-formal-feminino-visemes.glb',
    description:
      'Cabelo loiro longo, blazer cinza e gravata vinho.',
    gender: 'female',
  },
  {
    id: 'avatar-011-informal-masculino',
    version: 1,
    label: 'Camiseta cinza e cabelo preto',
    path: 'rehearsal/avatars/011-informal-masculino-visemes.glb',
    description:
      'Cabelo preto médio e camiseta cinza simples.',
    gender: 'male',
  },
  {
    id: 'avatar-012-informal-masculino',
    version: 1,
    label: 'Barba castanha e camiseta verde',
    path: 'rehearsal/avatars/012-informal-masculino-visemes.glb',
    description:
      'Cabelo castanho comprido, cavanhaque e camiseta verde.',
    gender: 'male',
  },
  {
    id: 'avatar-013-informal-masculino',
    version: 1,
    label: 'Careca de barba e camiseta cinza',
    path: 'rehearsal/avatars/013-informal-masculino-visemes.glb',
    description:
      'Careca, barba preta e camiseta cinza de mangas brancas.',
    gender: 'male',
  },
  {
    id: 'avatar-014-informal-feminino',
    version: 1,
    label: 'Cabelo preto e gola cinza',
    path: 'rehearsal/avatars/014-informal-feminino-visemes.glb',
    description:
      'Cabelo preto longo e liso com blusa cinza de gola alta.',
    gender: 'female',
  },
  {
    id: 'avatar-015-informal-feminino',
    version: 1,
    label: 'Moletom amarelo',
    path: 'rehearsal/avatars/015-informal-feminino-visemes.glb',
    description:
      'Cabelo castanho liso e moletom amarelo com capuz.',
    gender: 'female',
  },
  {
    id: 'avatar-016-informal-feminino',
    version: 1,
    label: 'Óculos e cabelo ondulado curto',
    path: 'rehearsal/avatars/016-informal-feminino-visemes.glb',
    description:
      'Cabelo castanho ondulado na altura do queixo, óculos e blusa amarela.',
    gender: 'female',
  },
  {
    id: 'avatar-017-exotic-feminino',
    version: 1,
    label: 'Franja e jaqueta preta',
    path: 'rehearsal/avatars/017-exotic-feminino-visemes.glb',
    description:
      'Cabelo preto liso com franja, olhos verdes e jaqueta preta.',
    gender: 'female',
  },
  {
    id: 'avatar-018-exotic-feminino',
    version: 1,
    label: 'Cabelo vermelho e blazer vermelho',
    path: 'rehearsal/avatars/018-exotic-feminino-visemes.glb',
    description:
      'Cabelo vermelho curto, óculos redondos e blazer vermelho.',
    gender: 'female',
  },
  {
    id: 'avatar-formal-masculino',
    version: 1,
    label: 'Barba e gravata preta',
    path: 'rehearsal/avatars/formal-masculino-visemes.glb',
    description:
      'Cabelo preto, barba desenhada e camisa azul-clara com gravata preta.',
    gender: 'male',
  },
  {
    id: 'avatar-formal-masculino-03',
    version: 1,
    label: 'Careca de blazer azul',
    path: 'rehearsal/avatars/formal-masculino-03-visemes.glb',
    description:
      'Careca, barba cheia, blazer azul e gravata listrada.',
    gender: 'male',
  },
  {
    id: 'avatar-formal-masculino-04',
    version: 1,
    label: 'Óculos e cabelo crespo',
    path: 'rehearsal/avatars/formal-masculino-04-visemes.glb',
    description:
      'Cabelo crespo curto, óculos escuros e camisa clara com gravata preta.',
    gender: 'male',
  },
  {
    id: 'avatar-formal-masculino-05',
    version: 1,
    label: 'Loiro de barba e blazer azul',
    path: 'rehearsal/avatars/formal-masculino-05-visemes.glb',
    description:
      'Cabelo loiro, barba clara, blazer azul e gravata listrada.',
    gender: 'male',
  },
  {
    id: 'avatar-formal-masculino-06',
    version: 1,
    label: 'Careca de blazer bege',
    path: 'rehearsal/avatars/formal-masculino-06-visemes.glb',
    description:
      'Careca, barba cheia, blazer bege e gravata vinho.',
    gender: 'male',
  },
  {
    id: 'avatar-formal-masculino-terno-azul-barba',
    version: 1,
    label: 'Terno azul e barba',
    path: 'rehearsal/avatars/formal-masculino-terno-azul-barba-visemes.glb',
    description:
      'Cabelo preto, barba cheia, terno azul e gravata listrada.',
    gender: 'male',
  },
  {
    id: 'avatar-informal-feminino',
    version: 1,
    label: 'Cabelo rosa e camiseta cinza',
    path: 'rehearsal/avatars/informal-feminino-visemes.glb',
    description:
      'Cabelo rosa na altura do queixo e camiseta cinza.',
    gender: 'female',
  },
  {
    id: 'avatar-informal-masculino-jaqueta-colorida',
    version: 1,
    label: 'Jaqueta estampada colorida',
    path: 'rehearsal/avatars/informal-masculino-jaqueta-colorida-visemes.glb',
    description:
      'Cabelo preto, barba curta e jaqueta estampada em cores vivas.',
    gender: 'male',
  },
  {
    id: 'avatar-informal-masculino-camisa-salmao',
    version: 1,
    label: 'Careca de camisa salmão',
    path: 'rehearsal/avatars/mecanico-visemes.glb',
    description:
      'Careca, barba curta e camisa salmão sobre camiseta branca.',
    gender: 'male',
  },
] as const
export const REHEARSAL_BACKGROUND_CATALOG_SEEDS = [
  {
    id: 'office-executive',
    version: 1,
    label: 'Escritório executivo',
    path: 'rehearsal/backgrounds/office-executive.png',
  },
  {
    id: 'office-creative',
    version: 1,
    label: 'Escritório criativo',
    path: 'rehearsal/backgrounds/office-creative.png',
  },
  {
    id: 'open-field',
    version: 1,
    label: 'Campo aberto',
    path: 'rehearsal/backgrounds/open-field.png',
  },
  {
    id: 'fun-rooftop-minigolf',
    version: 1,
    label: 'Minigolfe no terraço',
    path: 'rehearsal/backgrounds/fun-rooftop-minigolf.png',
  },
  {
    id: 'satanic-office',
    version: 1,
    label: 'Escritório satânico',
    path: 'rehearsal/backgrounds/satanic-office.png',
  },
] as const

export const REHEARSAL_AVATAR_REQUIRED_VISEMES = [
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
] as const
const CatalogAvatarDocumentSchema = z.object({
  meshes: z.array(
    z.object({
      extras: z.object({ targetNames: z.array(z.string()) }).optional(),
      primitives: z.array(
        z.object({
          targets: z.array(z.record(z.string(), z.number())).optional(),
        }),
      ),
    }),
  ),
})

/** Provisioning inputs are approved local artifacts, never browser-provided URLs. */
export async function provisionRehearsalCatalog(
  database: AppDatabase,
  mediaRoot: string,
) {
  const artifacts = await Promise.all(
    [
      ...REHEARSAL_AVATAR_CATALOG_SEEDS,
      ...REHEARSAL_BACKGROUND_CATALOG_SEEDS,
    ].map(async (seed) => {
      const bytes = await readFile(
        new URL(`../../../public/${seed.path}`, import.meta.url),
      )
      const hash = createHash('sha256').update(bytes).digest('hex')
      let visemeValidation: RehearsalAvatarVisemeValidation | null = null
      if (seed.path.endsWith('.glb')) {
        if (
          bytes.readUInt32LE(0) !== 0x46546c67 ||
          bytes.readUInt32LE(4) !== 2 ||
          bytes.readUInt32LE(8) !== bytes.length
        ) {
          throw new Error(`invalid approved avatar container: ${seed.id}`)
        }
        const document = CatalogAvatarDocumentSchema.parse(
          JSON.parse(
            bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString('utf8'),
          ),
        )
        const speechMesh = document.meshes.find(
          (mesh) =>
            REHEARSAL_AVATAR_REQUIRED_VISEMES.every((name) =>
              mesh.extras?.targetNames.includes(name),
            ) &&
            mesh.primitives.every(
              (primitive) =>
                primitive.targets?.length === mesh.extras?.targetNames.length,
            ),
        )
        if (!speechMesh)
          throw new Error(
            `approved avatar lacks the required speech targets: ${seed.id}`,
          )
        visemeValidation = {
          format: 'glTF-2.0',
          requiredVisemes: [...REHEARSAL_AVATAR_REQUIRED_VISEMES],
        }
      }
      const storageKey = `${hash}.${visemeValidation ? 'glb' : 'png'}`
      try {
        await writeFile(join(mediaRoot, storageKey), bytes, { flag: 'wx' })
      } catch (error) {
        if (
          !(error instanceof Error) ||
          !('code' in error) ||
          error.code !== 'EEXIST'
        )
          throw error
        const existing = await readFile(join(mediaRoot, storageKey))
        if (createHash('sha256').update(existing).digest('hex') !== hash)
          throw new Error(`immutable media object changed: ${storageKey}`)
      }
      return { seed, bytes, hash, storageKey, visemeValidation }
    }),
  )
  await runDatabaseWriteTransaction(database, async (transaction) => {
    const now = new Date()
    for (const {
      seed,
      bytes,
      hash,
      storageKey,
      visemeValidation,
    } of artifacts) {
      const mediaId = `media:${hash}`
      await transaction
        .insert(mediaObjects)
        .values({
          id: mediaId,
          storageKey,
          contentHash: hash,
          mimeType: visemeValidation ? 'model/gltf-binary' : 'image/png',
          byteSize: bytes.length,
          createdAt: now,
        })
        .onConflictDoNothing()
        .run()
      const storedMedia = await transaction
        .select()
        .from(mediaObjects)
        .where(eq(mediaObjects.storageKey, storageKey))
        .get()
      if (!storedMedia || storedMedia.contentHash !== hash)
        throw new Error(`immutable catalog file was replaced: ${seed.path}`)
      if (visemeValidation) {
        const avatar = REHEARSAL_AVATAR_CATALOG_SEEDS.find(
          (entry) => entry.id === seed.id,
        )!
        await transaction
          .insert(avatarAssets)
          .values({
            id: seed.id,
            label: seed.label,
            description: avatar.description,
            createdAt: now,
            updatedAt: now,
          })
          // Name and description are display text: a renamed seed reaches
          // databases that already hold the avatar. Versions stay immutable.
          .onConflictDoUpdate({
            target: avatarAssets.id,
            set: {
              label: seed.label,
              description: avatar.description,
              updatedAt: now,
            },
          })
          .run()
        const existingVersion = await transaction
          .select()
          .from(avatarAssetVersions)
          .where(eq(avatarAssetVersions.id, `${seed.id}:v${seed.version}`))
          .get()
        if (existingVersion && existingVersion.mediaObjectId !== mediaId)
          throw new Error(`avatar ${seed.id} changed without a new version`)
        await transaction
          .insert(avatarAssetVersions)
          .values({
            id: `${seed.id}:v${seed.version}`,
            avatarAssetId: seed.id,
            version: seed.version,
            mediaObjectId: mediaId,
            gender: avatar.gender,
            provider: 'ready-player-me',
            visemeValidation,
            createdAt: now,
          })
          .onConflictDoNothing()
          .run()
      } else {
        await transaction
          .insert(backgroundAssets)
          .values({
            id: seed.id,
            label: seed.label,
            createdAt: now,
            updatedAt: now,
          })
          .onConflictDoNothing()
          .run()
        const existingVersion = await transaction
          .select()
          .from(backgroundAssetVersions)
          .where(eq(backgroundAssetVersions.id, `${seed.id}:v${seed.version}`))
          .get()
        if (existingVersion && existingVersion.mediaObjectId !== mediaId)
          throw new Error(`background ${seed.id} changed without a new version`)
        await transaction
          .insert(backgroundAssetVersions)
          .values({
            id: `${seed.id}:v${seed.version}`,
            backgroundAssetId: seed.id,
            version: seed.version,
            mediaObjectId: mediaId,
            createdAt: now,
          })
          .onConflictDoNothing()
          .run()
      }
    }
    for (const profile of getVoiceProfiles()) {
      await transaction
        .insert(speechProfiles)
        .values({
          id: profile.id,
          label: profile.label,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoNothing()
        .run()
      const id = `${profile.id}:v${profile.version}`
      const stored = await transaction
        .select()
        .from(speechProfileVersions)
        .where(eq(speechProfileVersions.id, id))
        .get()
      const pipeline = LiveAgentSpeechPipelineSchema.parse(profile.pipeline)
      if (
        stored &&
        (JSON.stringify(stored.pipeline) !== JSON.stringify(pipeline) ||
          stored.voiceName !== profile.voiceName ||
          stored.gender !== profile.gender ||
          stored.previewSampleText !== profile.previewSampleText)
      ) {
        throw new Error(
          `speech profile ${id} changed without a version increment`,
        )
      }
      await transaction
        .update(speechProfileVersions)
        .set({ current: false })
        .where(
          and(
            eq(speechProfileVersions.profileId, profile.id),
            ne(speechProfileVersions.id, id),
          ),
        )
        .run()
      await transaction
        .insert(speechProfileVersions)
        .values({
          id,
          profileId: profile.id,
          version: profile.version,
          pipeline,
          voiceName: profile.voiceName,
          gender: profile.gender,
          previewSampleText: profile.previewSampleText,
          current: true,
          createdAt: now,
        })
        .onConflictDoNothing()
        .run()
      await transaction
        .update(speechProfileVersions)
        .set({ current: true })
        .where(eq(speechProfileVersions.id, id))
        .run()
    }
  })
}

export async function findStoredSpeechProfile(
  database: AppDatabase | AppDatabaseTransaction,
  profileId: string,
) {
  const row = await database
    .select({ profile: speechProfiles, version: speechProfileVersions })
    .from(speechProfiles)
    .innerJoin(
      speechProfileVersions,
      eq(speechProfileVersions.profileId, speechProfiles.id),
    )
    .where(
      and(
        eq(speechProfiles.id, profileId),
        eq(speechProfiles.enabled, true),
        eq(speechProfileVersions.current, true),
      ),
    )
    .get()
  if (!row)
    return Result.err(new LiveAgentVoiceProfileUnknownError({ profileId }))
  const pipeline = LiveAgentSpeechPipelineSchema.parse(row.version.pipeline)
  return Result.ok({
    id: row.profile.id,
    versionId: row.version.id,
    version: row.version.version,
    label: row.profile.label,
    gender: row.version.gender,
    voiceName: row.version.voiceName,
    locale: pipeline.locale,
    language: pipeline.stt.languageHint,
    previewSampleText: row.version.previewSampleText,
    pipeline,
  })
}
