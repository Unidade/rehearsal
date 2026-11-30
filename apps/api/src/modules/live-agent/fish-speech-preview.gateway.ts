import { Result } from 'better-result'
import { LIVE_AGENT_SPEECH_PROVIDER } from '@rehearsal/shared/contracts/live-agent'
import {
  LiveAgentSpeechProfilePreviewNotConfiguredError,
  LiveAgentSpeechProfilePreviewSynthesisFailedError,
} from './live-agent-error.js'

const FISH_SPEECH_PREVIEW_ENDPOINT = 'https://api.fish.audio/v1/tts'
const FISH_SPEECH_PREVIEW_TIMEOUT_MS = 20_000
/** Fish answers a refused or empty synthesis with a body far below this. */
const FISH_SPEECH_PREVIEW_MINIMUM_AUDIO_BYTES = 1_000
/**
 * Authoring replays the same few samples while an Instructor compares voices.
 * Keeping the latest ones makes a replay free; the bound keeps memory small.
 */
const FISH_SPEECH_PREVIEW_CACHE_CAPACITY = 32

export const LIVE_AGENT_SPEECH_PREVIEW_AUDIO_CONTENT_TYPE = 'audio/mpeg'

export interface LiveAgentSpeechPreviewSynthesisRequest {
  model: string
  voiceId: string
  text: string
}

export type LiveAgentSpeechPreviewSynthesisError =
  | LiveAgentSpeechProfilePreviewNotConfiguredError
  | LiveAgentSpeechProfilePreviewSynthesisFailedError

/** Speaks one short authoring sample in a profile's recorded voice. */
export interface LiveAgentSpeechPreviewGateway {
  synthesizeLiveAgentSpeechPreview(
    request: LiveAgentSpeechPreviewSynthesisRequest,
  ): Promise<Result<Uint8Array, LiveAgentSpeechPreviewSynthesisError>>
}

/**
 * The Fish Audio text-to-speech API, with the same voice, model, latency mode,
 * and normalization the Agent's Fish plugin uses, so the Instructor hears what
 * a Student will. Only MP3 differs, because a browser plays it directly.
 *
 * Concurrent requests for one sample share a single provider call, and a
 * failed call is never cached.
 */
export function createFishSpeechPreviewGateway(
  apiKey: string | undefined,
  fetchFishSpeech: typeof fetch = fetch,
): LiveAgentSpeechPreviewGateway {
  const cachedSpeechPreviews = new Map<string, Promise<Result<Uint8Array, LiveAgentSpeechPreviewSynthesisError>>>()

  async function requestFishSpeechPreview(
    request: LiveAgentSpeechPreviewSynthesisRequest,
    fishApiKey: string,
  ): Promise<Result<Uint8Array, LiveAgentSpeechProfilePreviewSynthesisFailedError>> {
    const failSynthesis = (providerStatus: number | null, cause: unknown) =>
      Result.err(new LiveAgentSpeechProfilePreviewSynthesisFailedError({
        provider: LIVE_AGENT_SPEECH_PROVIDER.FISH,
        providerStatus,
        cause,
      }))
    let response: Response
    try {
      response = await fetchFishSpeech(FISH_SPEECH_PREVIEW_ENDPOINT, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${fishApiKey}`,
          'Content-Type': 'application/json',
          model: request.model,
        },
        body: JSON.stringify({
          text: request.text,
          reference_id: request.voiceId,
          format: 'mp3',
          mp3_bitrate: 64,
          normalize: true,
          latency: 'balanced',
        }),
        signal: AbortSignal.timeout(FISH_SPEECH_PREVIEW_TIMEOUT_MS),
      })
    } catch (cause) {
      return failSynthesis(null, cause)
    }
    if (!response.ok) return failSynthesis(response.status, await response.text().catch(() => null))
    let audio: Uint8Array
    try {
      audio = new Uint8Array(await response.arrayBuffer())
    } catch (cause) {
      return failSynthesis(response.status, cause)
    }
    if (audio.byteLength < FISH_SPEECH_PREVIEW_MINIMUM_AUDIO_BYTES) {
      return failSynthesis(response.status, new Error(`Fish returned ${audio.byteLength} bytes of audio`))
    }
    return Result.ok(audio)
  }

  return {
    synthesizeLiveAgentSpeechPreview(request) {
      if (!apiKey) {
        return Promise.resolve(Result.err(new LiveAgentSpeechProfilePreviewNotConfiguredError({
          provider: LIVE_AGENT_SPEECH_PROVIDER.FISH,
        })))
      }
      const cacheKey = JSON.stringify([request.model, request.voiceId, request.text])
      const cached = cachedSpeechPreviews.get(cacheKey)
      if (cached) {
        // Re-insert so the Map's insertion order stays least-recently-used first.
        cachedSpeechPreviews.delete(cacheKey)
        cachedSpeechPreviews.set(cacheKey, cached)
        return cached
      }
      const synthesis = requestFishSpeechPreview(request, apiKey).then((result) => {
        if (result.isErr()) cachedSpeechPreviews.delete(cacheKey)
        return result
      })
      cachedSpeechPreviews.set(cacheKey, synthesis)
      if (cachedSpeechPreviews.size > FISH_SPEECH_PREVIEW_CACHE_CAPACITY) {
        const leastRecentlyUsedKey = cachedSpeechPreviews.keys().next().value
        if (leastRecentlyUsedKey !== undefined) cachedSpeechPreviews.delete(leastRecentlyUsedKey)
      }
      return synthesis
    },
  }
}
