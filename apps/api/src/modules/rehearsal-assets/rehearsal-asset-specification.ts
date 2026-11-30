import { z } from 'zod'

export const RehearsalMediaTechnicalMetadataSchema = z.strictObject({
  widthPixels: z.number().int().positive().optional(),
  heightPixels: z.number().int().positive().optional(),
})
export const RehearsalAssetImportProvenanceSchema = z.strictObject({
  sourceHash: z.string().length(64).optional(),
  transformations: z.array(z.string().min(1)),
  toolVersions: z.record(z.string(), z.string()).optional(),
})
export const RehearsalAvatarVisemeValidationSchema = z.strictObject({
  format: z.literal('glTF-2.0'),
  requiredVisemes: z.array(z.string().min(1)),
})
export type RehearsalMediaTechnicalMetadata = z.infer<
  typeof RehearsalMediaTechnicalMetadataSchema
>
export type RehearsalAssetImportProvenance = z.infer<
  typeof RehearsalAssetImportProvenanceSchema
>
export type RehearsalAvatarVisemeValidation = z.infer<
  typeof RehearsalAvatarVisemeValidationSchema
>
