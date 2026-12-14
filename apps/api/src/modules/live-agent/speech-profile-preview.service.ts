import type { FastifyInstance } from 'fastify'
import { findStoredSpeechProfile } from '../rehearsal-assets/rehearsal-catalog.repository.js'

/**
 * Speaks a short sample in an authored Speech Profile's voice, so an
 * Instructor hears the Stakeholder before publishing. The text is the
 * Instructor's own, such as the First Message, or the profile's sample in its
 * language. Previews touch no Room, Rehearsal, or live session.
 */
export async function synthesizeSpeechProfilePreview(
  fastify: FastifyInstance,
  speechProfileId: string,
  text: string | undefined,
) {
  const profileResult = await findStoredSpeechProfile(
    fastify.db,
    speechProfileId,
  )
  if (profileResult.isErr()) return profileResult
  const profile = profileResult.value
  const audioResult =
    await fastify.liveAgentSpeechPreviewGateway.synthesizeLiveAgentSpeechPreview(
      {
        model: profile.pipeline.tts.model,
        voiceId: profile.pipeline.tts.voiceId,
        text: text ?? profile.previewSampleText,
      },
    )
  if (audioResult.isErr()) {
    fastify.log.warn(
      {
        speechProfileId: profile.id,
        errorName: audioResult.error.name,
        providerStatus:
          'providerStatus' in audioResult.error
            ? audioResult.error.providerStatus
            : null,
      },
      'speech profile preview synthesis failed',
    )
  }
  return audioResult
}
