import { asc, eq } from 'drizzle-orm'
import { Result, TaggedError } from 'better-result'
import type { FastifyInstance } from 'fastify'
import type { AppDatabase, AppDatabaseTransaction } from '../../db/database.js'
import {
  avatarAssets,
  avatarAssetVersions,
  backgroundAssets,
  backgroundAssetVersions,
  mediaObjects,
  speechProfiles,
} from '../../db/domain.schema.js'
import { findStoredSpeechProfile } from './rehearsal-catalog.repository.js'

export const REHEARSAL_ASSET_ERROR_NAME = {
  AVATAR_UNKNOWN: 'RehearsalAvatarAssetUnknownError',
  BACKGROUND_UNKNOWN: 'RehearsalBackgroundAssetUnknownError',
} as const
export class RehearsalAvatarAssetUnknownError extends TaggedError(
  REHEARSAL_ASSET_ERROR_NAME.AVATAR_UNKNOWN,
)<{ avatarAssetVersionId: string }> {}
export class RehearsalBackgroundAssetUnknownError extends TaggedError(
  REHEARSAL_ASSET_ERROR_NAME.BACKGROUND_UNKNOWN,
)<{ backgroundAssetVersionId: string }> {}

export function authorizeRehearsalAvatarAsset<T extends { enabled: boolean }>(
  avatarAssetVersionId: string,
  asset: T | undefined,
): Result<T, RehearsalAvatarAssetUnknownError> {
  return asset?.enabled
    ? Result.ok(asset)
    : Result.err(new RehearsalAvatarAssetUnknownError({ avatarAssetVersionId }))
}
export function authorizeRehearsalBackgroundAsset<
  T extends { enabled: boolean },
>(
  backgroundAssetVersionId: string,
  asset: T | undefined,
): Result<T, RehearsalBackgroundAssetUnknownError> {
  return asset?.enabled
    ? Result.ok(asset)
    : Result.err(
        new RehearsalBackgroundAssetUnknownError({ backgroundAssetVersionId }),
      )
}

export function resolveRehearsalMediaUrl(contentHash: string) {
  return `/assets/rehearsal/media/${contentHash}`
}

export async function findRehearsalVisualAssets(
  database: AppDatabase | AppDatabaseTransaction,
  avatarAssetVersionId: string,
  backgroundAssetVersionId: string,
) {
  const avatar = await database
    .select({
      version: avatarAssetVersions,
      asset: avatarAssets,
      media: mediaObjects,
    })
    .from(avatarAssetVersions)
    .innerJoin(
      avatarAssets,
      eq(avatarAssets.id, avatarAssetVersions.avatarAssetId),
    )
    .innerJoin(
      mediaObjects,
      eq(mediaObjects.id, avatarAssetVersions.mediaObjectId),
    )
    .where(eq(avatarAssetVersions.id, avatarAssetVersionId))
    .get()
  const background = await database
    .select({
      version: backgroundAssetVersions,
      asset: backgroundAssets,
      media: mediaObjects,
    })
    .from(backgroundAssetVersions)
    .innerJoin(
      backgroundAssets,
      eq(backgroundAssets.id, backgroundAssetVersions.backgroundAssetId),
    )
    .innerJoin(
      mediaObjects,
      eq(mediaObjects.id, backgroundAssetVersions.mediaObjectId),
    )
    .where(eq(backgroundAssetVersions.id, backgroundAssetVersionId))
    .get()
  return {
    avatar: avatar && {
      id: avatar.version.id,
      label: avatar.asset.label,
      description: avatar.asset.description,
      enabled: avatar.asset.enabled,
      gender: avatar.version.gender,
      provider: avatar.version.provider ?? 'unknown',
      modelPath: resolveRehearsalMediaUrl(avatar.media.contentHash),
    },
    background: background && {
      id: background.version.id,
      label: background.asset.label,
      enabled: background.asset.enabled,
      imagePath: resolveRehearsalMediaUrl(background.media.contentHash),
    },
  }
}

export async function getRehearsalAssetCatalog(fastify: FastifyInstance) {
  const avatars = await fastify.db
    .select({
      asset: avatarAssets,
      version: avatarAssetVersions,
      media: mediaObjects,
    })
    .from(avatarAssetVersions)
    .innerJoin(
      avatarAssets,
      eq(avatarAssets.id, avatarAssetVersions.avatarAssetId),
    )
    .innerJoin(
      mediaObjects,
      eq(mediaObjects.id, avatarAssetVersions.mediaObjectId),
    )
    .where(eq(avatarAssets.enabled, true))
    .orderBy(asc(avatarAssets.label))
    .all()
  const backgrounds = await fastify.db
    .select({
      asset: backgroundAssets,
      version: backgroundAssetVersions,
      media: mediaObjects,
    })
    .from(backgroundAssetVersions)
    .innerJoin(
      backgroundAssets,
      eq(backgroundAssets.id, backgroundAssetVersions.backgroundAssetId),
    )
    .innerJoin(
      mediaObjects,
      eq(mediaObjects.id, backgroundAssetVersions.mediaObjectId),
    )
    .where(eq(backgroundAssets.enabled, true))
    .orderBy(asc(backgroundAssets.label))
    .all()
  const profiles = await fastify.db
    .select()
    .from(speechProfiles)
    .where(eq(speechProfiles.enabled, true))
    .all()
  const speechProfileResults = await Promise.all(
    profiles.map((profile) => findStoredSpeechProfile(fastify.db, profile.id)),
  )
  return {
    avatars: avatars.map(({ asset, version, media }) => ({
      id: version.id,
      label: asset.label,
      path: resolveRehearsalMediaUrl(media.contentHash),
      description: asset.description,
      gender: version.gender,
      provider: version.provider ?? 'unknown',
    })),
    backgrounds: backgrounds.map(({ asset, version, media }) => ({
      id: version.id,
      label: asset.label,
      path: resolveRehearsalMediaUrl(media.contentHash),
    })),
    speechProfiles: speechProfileResults
      .filter((result) => result.isOk())
      .map((result) => {
        if (result.isErr())
          throw new Error('speech profile result changed after filtering')
        const profile = result.value
        return {
          id: profile.id,
          label: profile.label,
          gender: profile.gender,
          voiceName: profile.voiceName,
          language: profile.language,
          locale: profile.locale,
        }
      }),
  }
}
