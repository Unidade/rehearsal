import {
  LIVE_AGENT_SPEECH_PROVIDER,
  type LiveAgentSpeechPipeline,
} from '@rehearsal/shared/contracts/live-agent'
import { STAKEHOLDER_DEEPSEEK_MODEL } from '../../shared/deepseek/deepseek-models.js'

/**
 * The catalogue of voices an Instructor may give a Simulated Stakeholder.
 *
 * A profile is the whole speech pipeline for one voice, in one place: which
 * speech-to-text model transcribes the Student, which language model answers,
 * which text-to-speech model and voice speak, and how turns, interruptions,
 * and same-provider retries behave. Publication pins the current immutable
 * version on the Room configuration. Every attempt resolves it through the
 * Rehearsal and Room; the Agent holds no model ids of its own. Bump `version`
 * whenever the pipeline changes. Existing Published Rooms keep their version.
 *
 * Fish Audio voice ids are public marketplace reference ids. Instructors
 * choose the voice independently of the avatar.
 */

export const VOICE_PROFILE = {
  ENGLISH_FEMALE: 'female-en-us',
  PORTUGUESE_FEMALE: 'female-pt-br',
  ENGLISH_MALE: 'male-en-us',
  PORTUGUESE_MALE: 'male-pt-br',
} as const

export type VoiceProfileId = (typeof VOICE_PROFILE)[keyof typeof VOICE_PROFILE]

const DEEPGRAM_STT_MODEL = {
  FLUX_GENERAL_MULTI: 'flux-general-multi',
} as const

/**
 * The `-free` suffix is what makes the model run without API credit: Fish
 * bills API usage separately from platform credits, so the paid `s2.1-pro`
 * answers 402 on a zero balance and takes the conversation down with it.
 */
const FISH_TTS_MODEL = {
  S2_1_PRO_FREE: 's2.1-pro-free',
} as const

/** The installed LiveKit Agents defaults, stated so the recorded setup names them. */
const LIVEKIT_DEFAULT_PROVIDER_CONNECTION = {
  timeoutMs: 10_000,
  maxRetry: 3,
  retryIntervalMs: 2_000,
} as const

/**
 * DeepSeek `deepseek-flash` with thinking disabled answered its first token in
 * a median of about 1 s and at most about 1.9 s across a short pt-BR sample on
 * the deployment key. A 5 s timeout leaves more than twice that maximum, and
 * a single same-model retry keeps a stalled turn under about 10 s instead of
 * the installed default's 40 s or more. Re-measure before changing it.
 */
const DEEPSEEK_LIVE_PROVIDER_CONNECTION = {
  timeoutMs: 5_000,
  maxRetry: 1,
  retryIntervalMs: 500,
} as const

export interface VoiceProfileDefinition {
  id: string
  /** Increases whenever `pipeline` changes, so recorded setups stay comparable. */
  version: number
  label: string
  gender: 'male' | 'female' | 'neutral'
  voiceName: string
  language: 'en' | 'pt'
  locale: 'en-US' | 'pt-BR'
  /** What the voice says when an Instructor previews it without a text of their own. */
  previewSampleText: string
  pipeline: LiveAgentSpeechPipeline
}

function buildDeepgramDeepSeekFishPipeline(
  locale: LiveAgentSpeechPipeline['locale'],
  languageHint: LiveAgentSpeechPipeline['stt']['languageHint'],
  fishVoiceId: string,
): LiveAgentSpeechPipeline {
  return {
    locale,
    stt: {
      provider: LIVE_AGENT_SPEECH_PROVIDER.DEEPGRAM,
      model: DEEPGRAM_STT_MODEL.FLUX_GENERAL_MULTI,
      languageHint,
      connection: LIVEKIT_DEFAULT_PROVIDER_CONNECTION,
    },
    llm: {
      provider: LIVE_AGENT_SPEECH_PROVIDER.DEEPSEEK,
      model: STAKEHOLDER_DEEPSEEK_MODEL,
      thinking: 'disabled',
      maxCompletionTokens: null,
      connection: DEEPSEEK_LIVE_PROVIDER_CONNECTION,
    },
    tts: {
      provider: LIVE_AGENT_SPEECH_PROVIDER.FISH,
      model: FISH_TTS_MODEL.S2_1_PRO_FREE,
      voiceId: fishVoiceId,
      connection: LIVEKIT_DEFAULT_PROVIDER_CONNECTION,
    },
    turnHandling: {
      // Deepgram Flux reports its own turn boundaries.
      turnDetection: 'stt',
      // Adaptive interruption needs LiveKit Cloud's inference gateway, which a
      // self-hosted LiveKit rejects; VAD is what the framework falls back to.
      interruption: 'vad',
      preemptiveGeneration: true,
      maxUnrecoverableErrors: 3,
    },
  }
}

/**
 * A static table rather than a database one: these ids track what the model
 * providers support, which is a deployment concern, not something an Instructor
 * authors. A Room stores only the profile id it picked.
 */
const VOICE_PROFILES: readonly VoiceProfileDefinition[] = [
  {
    id: VOICE_PROFILE.PORTUGUESE_MALE,
    version: 1,
    label: 'Masculina - Português (Brasil)',
    gender: 'male',
    voiceName: 'Homem novo',
    language: 'pt',
    locale: 'pt-BR',
    previewSampleText:
      'Olá! Eu sou o cliente desta entrevista. Pode me perguntar o que precisar sobre o nosso processo.',
    pipeline: buildDeepgramDeepSeekFishPipeline(
      'pt-BR',
      'pt',
      '7f9e39457c094a1888826499ec7daa29',
    ),
  },
  {
    id: VOICE_PROFILE.PORTUGUESE_FEMALE,
    version: 1,
    label: 'Feminina - Português (Brasil)',
    gender: 'female',
    voiceName: 'Beatriz',
    language: 'pt',
    locale: 'pt-BR',
    previewSampleText:
      'Olá! Eu sou a cliente desta entrevista. Pode me perguntar o que precisar sobre o nosso processo.',
    pipeline: buildDeepgramDeepSeekFishPipeline(
      'pt-BR',
      'pt',
      '0e26d2df0d0848e3b34099bfb55fd6ea',
    ),
  },
  {
    id: VOICE_PROFILE.ENGLISH_MALE,
    version: 1,
    label: 'Male - English (United States)',
    gender: 'male',
    voiceName: 'Energetic Male',
    language: 'en',
    locale: 'en-US',
    previewSampleText:
      'Hello! I am the client for this interview. Ask me anything you need to know about how we work.',
    pipeline: buildDeepgramDeepSeekFishPipeline(
      'en-US',
      'en',
      '802e3bc2b27e49c2995d23ef70e6ac89',
    ),
  },
  {
    id: VOICE_PROFILE.ENGLISH_FEMALE,
    version: 1,
    label: 'Female - English (United States)',
    gender: 'female',
    voiceName: 'Laura',
    language: 'en',
    locale: 'en-US',
    previewSampleText:
      'Hello! I am the client for this interview. Ask me anything you need to know about how we work.',
    pipeline: buildDeepgramDeepSeekFishPipeline(
      'en-US',
      'en',
      'e3cd384158934cc9a01029cd7d278634',
    ),
  },
]

export function getVoiceProfiles(): readonly VoiceProfileDefinition[] {
  return VOICE_PROFILES
}

/** The catalogue as the Instructor's authoring UI sees it. */
export function listPublicVoiceProfiles() {
  return VOICE_PROFILES.map((profile) => ({
    id: profile.id,
    label: profile.label,
    gender: profile.gender,
    voiceName: profile.voiceName,
    language: profile.language,
    locale: profile.locale,
  }))
}
