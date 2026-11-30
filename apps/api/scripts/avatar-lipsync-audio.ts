import { mkdir, writeFile } from 'node:fs/promises'
import { createFishSpeechPreviewGateway } from '../src/modules/live-agent/fish-speech-preview.gateway.js'
import { getVoiceProfiles } from '../src/modules/live-agent/voice-profiles.js'

const profile = getVoiceProfiles().find((entry) => entry.id === 'male-pt-br')
if (!profile) throw new Error('Portuguese speech profile is not provisioned')
const { model, voiceId } = profile.pipeline.tts
const text =
  'Olá! Podemos começar? Primeiro, preciso entender melhor o problema. Você prefere uma solução simples, ou uma opção mais completa? Muito bem. Vamos conversar com calma, passo a passo. Obrigado.'
if (!process.env.FISH_API_KEY)
  throw new Error(
    'FISH_API_KEY is required; run through the avatars:audio script.',
  )
// The fixture is synthesized exactly as an authoring voice preview is.
const audioResult = await createFishSpeechPreviewGateway(
  process.env.FISH_API_KEY,
).synthesizeLiveAgentSpeechPreview({ model, voiceId, text })
if (audioResult.isErr()) throw audioResult.error
const audio = audioResult.value
const directory = new URL('../../web/scripts/fixtures/', import.meta.url)
await mkdir(directory, { recursive: true })
await writeFile(new URL('avatar-lipsync-fish-pt-br.mp3', directory), audio)
await writeFile(
  new URL('avatar-lipsync-fish-pt-br.json', directory),
  `${JSON.stringify(
    {
      provider: 'fish',
      model,
      voiceId,
      profileId: profile.id,
      text,
      format: 'mp3',
      latency: 'balanced',
      bytes: audio.byteLength,
    },
    null,
    2,
  )}\n`,
)
console.log(`Saved Portuguese Fish speech fixture (${audio.byteLength} bytes).`)
