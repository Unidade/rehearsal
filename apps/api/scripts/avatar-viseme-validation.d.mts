import type { Buffer } from 'node:buffer'

export function validateAvatarVisemeGlbFormat(
  originalBytes: Buffer,
  transferredBytes: Buffer,
): Promise<{
  errors: number
  warnings: number
  inheritedWarningCodes: string[]
  introducedIssues: never[]
}>
