import assert from 'node:assert/strict'
import { test, vi } from 'vitest'
import { LIVE_AGENT_SPEECH_PROVIDER } from '@rehearsal/shared/contracts/live-agent'
import { createFishSpeechPreviewGateway } from '../../src/modules/live-agent/fish-speech-preview.gateway'
import {
  LiveAgentSpeechProfilePreviewNotConfiguredError,
  LiveAgentSpeechProfilePreviewSynthesisFailedError,
} from '../../src/modules/live-agent/live-agent-error'
import { mapLiveAgentErrorToHttp } from '../../src/modules/live-agent/live-agent-error.http'
import {
  VOICE_PROFILE,
  getVoiceProfiles,
} from '../../src/modules/live-agent/voice-profiles'
import {
  expectDomainResultError,
  expectDomainResultValue,
} from '../helpers/domain-result'

const portugueseProfile = getVoiceProfiles().find(
  (profile) => profile.id === VOICE_PROFILE.PORTUGUESE_MALE,
)!
const previewRequest = {
  model: portugueseProfile.pipeline.tts.model,
  voiceId: portugueseProfile.pipeline.tts.voiceId,
  text: 'Olá! Podemos começar?',
}
const synthesizedAudio = new Uint8Array(4_096).fill(7)

function answerFishSpeech(audio: Uint8Array = synthesizedAudio, status = 200) {
  return vi.fn<typeof fetch>(
    async () => new Response(audio.slice(), { status }),
  )
}

test('speech preview speaks with the profile voice, model, and Agent synthesis options', async () => {
  const fetchFishSpeech = answerFishSpeech()
  const gateway = createFishSpeechPreviewGateway(
    'fish-test-key',
    fetchFishSpeech,
  )

  const audio = expectDomainResultValue(
    await gateway.synthesizeLiveAgentSpeechPreview(previewRequest),
  )

  assert.deepEqual(audio, synthesizedAudio)
  const [url, init] = fetchFishSpeech.mock.calls[0]!
  assert.equal(url, 'https://api.fish.audio/v1/tts')
  const headers = init?.headers as Record<string, string>
  assert.equal(headers.Authorization, 'Bearer fish-test-key')
  assert.equal(headers.model, previewRequest.model)
  assert.deepEqual(JSON.parse(init?.body as string), {
    text: previewRequest.text,
    reference_id: previewRequest.voiceId,
    format: 'mp3',
    mp3_bitrate: 64,
    normalize: true,
    latency: 'balanced',
  })
})

test('speech preview shares one provider call per sample and replays it from the cache', async () => {
  const fetchFishSpeech = answerFishSpeech()
  const gateway = createFishSpeechPreviewGateway(
    'fish-test-key',
    fetchFishSpeech,
  )

  const [first, concurrent] = await Promise.all([
    gateway.synthesizeLiveAgentSpeechPreview(previewRequest),
    gateway.synthesizeLiveAgentSpeechPreview(previewRequest),
  ])
  const replay = await gateway.synthesizeLiveAgentSpeechPreview(previewRequest)
  await gateway.synthesizeLiveAgentSpeechPreview({
    ...previewRequest,
    text: 'Outro texto.',
  })

  assert.ok(first.isOk() && concurrent.isOk() && replay.isOk())
  assert.equal(fetchFishSpeech.mock.calls.length, 2)
})

test('speech preview never caches a provider failure', async () => {
  const fetchFishSpeech = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(new Response('payment required', { status: 402 }))
    .mockResolvedValueOnce(
      new Response(synthesizedAudio.slice(), { status: 200 }),
    )
  const gateway = createFishSpeechPreviewGateway(
    'fish-test-key',
    fetchFishSpeech,
  )

  const refused = expectDomainResultError(
    await gateway.synthesizeLiveAgentSpeechPreview(previewRequest),
    LiveAgentSpeechProfilePreviewSynthesisFailedError,
  )
  assert.equal(refused.providerStatus, 402)
  expectDomainResultValue(
    await gateway.synthesizeLiveAgentSpeechPreview(previewRequest),
  )
  assert.equal(fetchFishSpeech.mock.calls.length, 2)
})

test('speech preview rejects truncated audio and unreachable providers as synthesis failures', async () => {
  const truncated = createFishSpeechPreviewGateway(
    'fish-test-key',
    answerFishSpeech(new Uint8Array(10)),
  )
  expectDomainResultError(
    await truncated.synthesizeLiveAgentSpeechPreview(previewRequest),
    LiveAgentSpeechProfilePreviewSynthesisFailedError,
  )

  const unreachable = createFishSpeechPreviewGateway(
    'fish-test-key',
    vi.fn<typeof fetch>(async () => {
      throw new TypeError('fetch failed')
    }),
  )
  const failure = expectDomainResultError(
    await unreachable.synthesizeLiveAgentSpeechPreview(previewRequest),
    LiveAgentSpeechProfilePreviewSynthesisFailedError,
  )
  assert.equal(failure.providerStatus, null)
  assert.deepEqual(mapLiveAgentErrorToHttp(failure), {
    statusCode: 502,
    message: 'voice preview could not be synthesized',
  })
})

test('speech preview without a Fish key refuses without calling the provider', async () => {
  const fetchFishSpeech = answerFishSpeech()
  const gateway = createFishSpeechPreviewGateway(undefined, fetchFishSpeech)

  const failure = expectDomainResultError(
    await gateway.synthesizeLiveAgentSpeechPreview(previewRequest),
    LiveAgentSpeechProfilePreviewNotConfiguredError,
  )
  assert.equal(failure.provider, LIVE_AGENT_SPEECH_PROVIDER.FISH)
  assert.equal(fetchFishSpeech.mock.calls.length, 0)
  assert.deepEqual(mapLiveAgentErrorToHttp(failure), {
    statusCode: 503,
    message: 'voice preview is not configured',
  })
})

test.each([401, 403])(
  'provider access denial (%i) reports a configuration problem without exposing the response',
  async (status) => {
    const gateway = createFishSpeechPreviewGateway(
      'fish-test-key',
      async () => new Response('provider details', { status }),
    )
    const failure = expectDomainResultError(
      await gateway.synthesizeLiveAgentSpeechPreview(previewRequest),
      LiveAgentSpeechProfilePreviewSynthesisFailedError,
    )
    assert.deepEqual(mapLiveAgentErrorToHttp(failure), {
      statusCode: 503,
      message: 'voice preview is not configured',
    })
  },
)
