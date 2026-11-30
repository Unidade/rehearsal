import {
  LiveAgentJobMetadataSchema,
  type LiveAgentJobMetadata,
} from '@rehearsal/shared';

/**
 * Read the Live Agent Session from the LiveKit job dispatch metadata.
 *
 * Anything malformed, or missing either field, is treated as "no session":
 * a job the API did not dispatch through the Live Session module has no
 * Rehearsal behind it and must be refused rather than guessed at.
 */
export function parseLiveAgentJobMetadata(rawMetadata: string | undefined): LiveAgentJobMetadata | null {
  if (!rawMetadata) return null;
  try {
    const parsed = LiveAgentJobMetadataSchema.safeParse(JSON.parse(rawMetadata));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
