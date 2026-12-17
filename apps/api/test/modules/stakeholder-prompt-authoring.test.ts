import { stubDeepSeekClient } from '../helpers/deepseek'
import assert from 'node:assert/strict'
import { onTestFinished, test } from 'vitest'
import { buildRehearsalTestServer } from '../helpers/rehearsal-test-server'
import {
  buildStakeholderPersona,
  STAKEHOLDER_CONVERSATION_BEHAVIOR_PRESET,
} from '@rehearsal/shared'
import type { StakeholderPromptAuthoringRequest } from '@rehearsal/shared/contracts/stakeholder-prompt-authoring'
import {
  buildStakeholderPromptAuthoringModelInput,
  compileStakeholderPromptAuthoringResult,
  generateStakeholderPromptAuthoringDraft,
  StakeholderPromptAuthoringProviderUnavailableError,
} from '../../src/modules/stakeholder-prompts/stakeholder-prompt-authoring.service'
import { getRehearsalAssetCatalog } from '../../src/modules/rehearsal-assets/rehearsal-asset.service'
import { findStoredSpeechProfile } from '../../src/modules/rehearsal-assets/rehearsal-catalog.repository'
import { VOICE_PROFILE } from '../../src/modules/live-agent/voice-profiles'

const request = {
  businessScenario: 'Uma clínica controla agendamentos por mensagens.',
  stakeholderRole: 'Recepcionista da clínica',
  interviewGoal: 'Descobrir regras e exceções do agendamento.',
  discoverableInformation: 'Não pode haver dois pacientes no mesmo horário.',
  additionalBoundaries: 'Não revele o orçamento sem uma pergunta direta.',
  speechProfileId: 'unused-by-the-compiler',
  conversationBehaviorPreset:
    STAKEHOLDER_CONVERSATION_BEHAVIOR_PRESET.RESERVED_NOVICE,
} satisfies StakeholderPromptAuthoringRequest

function buildModelDraft(
  overrides: Partial<Parameters<typeof compileStakeholderPromptAuthoringResult>[1]> = {},
): Parameters<typeof compileStakeholderPromptAuthoringResult>[1] {
  return {
    stakeholderName: 'Rafael',
    stakeholderRole: 'Recepcionista da clínica',
    stakeholderDescription: 'Organiza a agenda diária da clínica.',
    interviewTopic:
      'Esta conversa é sobre um projeto só: um sistema de agendamento pra clínica.',
    characterBackground:
      'Você atende o balcão há seis anos e conhece os pacientes pelo nome.',
    personalWant: 'Você quer parar de remarcar consultas no improviso.',
    speakingStyle: 'Você fala rápido, entre um telefonema e outro.',
    scene: 'Terça à tarde, no balcão da recepção, num intervalo curto.',
    businessScenario: request.businessScenario,
    discoverableInformation: request.discoverableInformation,
    additionalBoundaries: request.additionalBoundaries,
    firstMessage: 'Oi. O telefone não para hoje, mas vamos lá.',
    sampleReplies:
      'Estudante: Como é seu dia? / Rafael: Telefone, fila e café frio.\nEstudante: Viu o jogo? / Rafael: Vi nada, tava fechando a agenda de amanhã.',
    ...overrides,
  }
}

test('stakeholder prompt compiler lays out a Portuguese character with fixed interview parts', () => {
  const result = compileStakeholderPromptAuthoringResult(
    request,
    buildModelDraft(),
    'pt-BR',
  )

  assert.match(
    result.systemPrompt,
    /^# Quem você é\nVocê é Rafael, Recepcionista da clínica\. Você atende/,
  )
  assert.match(result.systemPrompt, /O que você quer: Você quer parar/)
  assert.match(result.systemPrompt, /Jeito: sério e direto/)
  assert.match(result.systemPrompt, /Cena: Terça à tarde/)
  assert.match(
    result.systemPrompt,
    /# A entrevista \(isto não muda\)\nEsta conversa é sobre um projeto só/,
  )
  assert.ok(!result.systemPrompt.includes(request.interviewGoal))
  assert.ok(result.systemPrompt.includes(request.additionalBoundaries))
  assert.ok(result.systemPrompt.includes(request.discoverableInformation))
  assert.match(result.systemPrompt, /# Exemplos \(só de tom; nunca repita estas falas\)/)
  // The canned refusal that made Stakeholders loop is gone from the draft.
  assert.doesNotMatch(result.systemPrompt, /Não invente fatos|precisar confirmar/)
})

test('stakeholder prompt compiler produces an English character for an English voice', () => {
  const result = compileStakeholderPromptAuthoringResult(
    {
      ...request,
      conversationBehaviorPreset:
        STAKEHOLDER_CONVERSATION_BEHAVIOR_PRESET.SKEPTICAL_NOVICE,
    },
    buildModelDraft({
      stakeholderName: 'Michael',
      stakeholderRole: 'Clinic receptionist',
      stakeholderDescription: 'Coordinates the clinic schedule.',
      interviewTopic:
        'This conversation is about one project: a booking system for your clinic.',
      characterBackground: "You've worked the front desk for six years.",
      personalWant: 'You want to stop rebooking patients on the fly.',
      speakingStyle: 'You talk fast, between phone calls.',
      scene: 'Tuesday afternoon at the front desk.',
      businessScenario: 'A clinic manages appointments through text messages.',
      discoverableInformation: 'Two patients cannot share the same time slot.',
      additionalBoundaries:
        'Do not disclose the budget without a direct question.',
      firstMessage: 'Hello. We need a better way to manage appointments.',
      sampleReplies:
        'Student: How is your day? / Michael: Phones, a line and cold coffee.',
    }),
    'en-US',
  )

  assert.equal(
    result.firstMessage,
    'Hello. We need a better way to manage appointments.',
  )
  assert.match(
    result.systemPrompt,
    /^# Who you are\nYou are Michael, Clinic receptionist\./,
  )
  assert.match(result.systemPrompt, /Vibe: skeptical/)
  assert.match(result.systemPrompt, /# The interview \(this never changes\)/)
  assert.match(result.systemPrompt, /# Instructor boundaries \(always follow\)/)
  assert.doesNotMatch(result.systemPrompt, /Você é|Jeito|Cena|isto não muda/)
})

test('stakeholder prompt drafting keeps the name the Instructor typed', () => {
  const withName = {
    ...request,
    existingDraft: {
      stakeholderName: 'Zé',
      stakeholderDescription: '',
      firstMessage: '',
      systemPrompt: '',
    },
  }
  const modelInput = JSON.parse(
    buildStakeholderPromptAuthoringModelInput(withName, {
      locale: 'pt-BR',
      gender: 'male',
    }),
  )
  assert.equal(modelInput.stakeholderName, 'Zé')
  assert.equal(modelInput.stakeholderRole, request.stakeholderRole)

  const result = compileStakeholderPromptAuthoringResult(
    withName,
    buildModelDraft({ stakeholderName: 'Rafael' }),
    'pt-BR',
  )
  assert.equal(result.stakeholderName, 'Zé')
  assert.match(result.systemPrompt, /^# Quem você é\nVocê é Zé, Recepcionista/)
})

test('stakeholder prompt drafting chooses a name when the Instructor left it blank', () => {
  const modelInput = JSON.parse(
    buildStakeholderPromptAuthoringModelInput(request, {
      locale: 'pt-BR',
      gender: 'male',
    }),
  )
  assert.equal(modelInput.stakeholderName, null)
  const result = compileStakeholderPromptAuthoringResult(
    { ...request, existingDraft: { stakeholderName: '  ', stakeholderDescription: '', firstMessage: '', systemPrompt: '' } },
    buildModelDraft(),
    'pt-BR',
  )
  assert.equal(result.stakeholderName, 'Rafael')
})

test('stakeholder prompt compiler preserves brands and acronyms in roles', () => {
  const portuguese = compileStakeholderPromptAuthoringResult(
    request,
    buildModelDraft({ stakeholderRole: 'CEO da rede de clínicas' }),
    'pt-BR',
  )
  const english = compileStakeholderPromptAuthoringResult(
    { ...request, stakeholderRole: 'Uber driver' },
    buildModelDraft({ stakeholderName: 'Joe', stakeholderRole: 'Uber driver' }),
    'en-US',
  )
  assert.match(portuguese.systemPrompt, /Você é Rafael, CEO da rede de clínicas\./)
  assert.match(english.systemPrompt, /You are Joe, Uber driver\./)
})

for (const locale of ['pt-BR', 'en-US'] as const) {
  test(`${locale} reply rules let the Stakeholder talk about itself and vary its answers`, () => {
    const prompt = buildStakeholderPersona(
      { name: 'Célia', description: null, systemPrompt: 'Cenário.' },
      locale,
    )
    const expected =
      locale === 'pt-BR'
        ? [
            /Você é uma pessoa de verdade numa conversa, não um assistente/,
            /sua vida são assunto seu/,
            /você pode inventar/,
            /não invente nem deduza uma política de outra/,
            /reconhecimento de voz/,
            /O assunto da entrevista não muda/,
            /não escolhe tecnologias/,
          ]
        : [
            /You're a real person in a conversation, not an assistant/,
            /your life are yours to talk about freely/,
            /you may make up/,
            /don't invent them or infer one policy from another/,
            /speech recognition/,
            /The interview topic doesn't change/,
            /don't choose technologies/,
          ]
    for (const pattern of expected) assert.match(prompt, pattern)
    // A single canned gap answer and a stock request for examples made
    // Stakeholders repeat themselves; neither may come back.
    assert.doesNotMatch(
      prompt,
      /teria que conferir|I'd have to check|Neither confirm nor deny|Não afirme nem negue|ask for a practical example|peça um exemplo/,
    )
  })
}

test('prompt drafting reports a missing provider key', async () => {
  const { app, closeRehearsalTestServer } = await buildRehearsalTestServer()
  onTestFinished(closeRehearsalTestServer)
  const result = await generateStakeholderPromptAuthoringDraft(app, {
    ...request,
    speechProfileId: VOICE_PROFILE.PORTUGUESE_MALE,
  })
  assert.ok(result.isErr())
  assert.ok(result.error instanceof StakeholderPromptAuthoringProviderUnavailableError)
  assert.equal(result.error.reason, 'missing-api-key')
})

test('stakeholder prompt generation derives its language from the selected voice profile', async () => {
  const { app: fastify, closeRehearsalTestServer } =
    await buildRehearsalTestServer()
  onTestFinished(closeRehearsalTestServer)

  stubDeepSeekClient(fastify, async () => {
    const content = JSON.stringify(buildModelDraft())
    return Response.json({ choices: [{ message: { content } }] })
  })

  const portuguese = await generateStakeholderPromptAuthoringDraft(fastify, {
    ...request,
    speechProfileId: VOICE_PROFILE.PORTUGUESE_MALE,
  })
  const english = await generateStakeholderPromptAuthoringDraft(fastify, {
    ...request,
    speechProfileId: VOICE_PROFILE.ENGLISH_MALE,
  })

  assert.equal(portuguese.isOk(), true)
  assert.equal(english.isOk(), true)
  if (portuguese.isErr() || english.isErr()) return
  assert.match(portuguese.value.systemPrompt, /^# Quem você é/)
  assert.match(english.value.systemPrompt, /^# Who you are/)
})

test('stakeholder prompt generation tells the model the voice gender the persona must match', () => {
  const modelInput = JSON.parse(
    buildStakeholderPromptAuthoringModelInput(request, {
      locale: 'pt-BR',
      gender: 'male',
    }),
  )

  assert.equal(modelInput.stakeholderVoiceGender, 'male')
  assert.equal(modelInput.requiredOutputLanguage, 'pt-BR')
})

for (const locale of ['pt-BR', 'en-US'] as const) {
  test(`each ${locale} preset guides drafting and survives compilation at field limits`, () => {
    const cues = new Set<string>()
    for (const conversationBehaviorPreset of Object.values(
      STAKEHOLDER_CONVERSATION_BEHAVIOR_PRESET,
    )) {
      const brief = { ...request, conversationBehaviorPreset }
      const input = JSON.parse(
        buildStakeholderPromptAuthoringModelInput(brief, {
          locale,
          gender: 'male',
        }),
      )
      const cue = input.conversationBehaviorGuidance
      assert.match(cue, locale === 'pt-BR' ? /^Jeito: / : /^Vibe: /)
      cues.add(cue)
      const draft = compileStakeholderPromptAuthoringResult(
        brief,
        {
          stakeholderName: 'N'.repeat(160),
          stakeholderRole: 'R'.repeat(160),
          stakeholderDescription: 'D'.repeat(500),
          interviewTopic: 'T'.repeat(300),
          characterBackground: 'C'.repeat(700),
          personalWant: 'W'.repeat(400),
          speakingStyle: 'G'.repeat(700),
          scene: 'E'.repeat(400),
          businessScenario: 'S'.repeat(2000),
          discoverableInformation: 'I'.repeat(2000),
          additionalBoundaries: 'B'.repeat(1000),
          firstMessage: 'F'.repeat(1000),
          sampleReplies: 'X'.repeat(800),
        },
        locale,
      )
      assert.ok(draft.systemPrompt.includes(cue))
      const prompt = buildStakeholderPersona(
        {
          name: draft.stakeholderName,
          description: draft.stakeholderDescription,
          systemPrompt: draft.systemPrompt,
        },
        locale,
      )
      assert.match(
        prompt,
        locale === 'pt-BR' ? /# O que não muda/ : /# What stays fixed/,
      )
      assert.doesNotMatch(
        prompt,
        locale === 'pt-BR' ? /How you talk|Vibe:/ : /Você é|Como você fala|Jeito:/,
      )
    }
    assert.equal(
      cues.size,
      Object.keys(STAKEHOLDER_CONVERSATION_BEHAVIOR_PRESET).length,
    )
  })
}
test.each([401, 403])(
  'draft generation treats provider denial (%i) as unavailable configuration',
  async (status) => {
    const { app, closeRehearsalTestServer } = await buildRehearsalTestServer()
    onTestFinished(closeRehearsalTestServer)
    stubDeepSeekClient(app, async () =>
      Response.json({ error: { message: 'denied' } }, { status }),
    )
    const result = await generateStakeholderPromptAuthoringDraft(app, {
      ...request,
      speechProfileId: VOICE_PROFILE.PORTUGUESE_MALE,
    })
    assert.ok(result.isErr())
    assert.ok(
      result.error instanceof
        StakeholderPromptAuthoringProviderUnavailableError,
    )
    assert.equal(result.error.reason, 'provider-access-denied')
  },
)

test('both authoring languages offer a distinct female voice for preview, persona and live speech', async () => {
  const { app, closeRehearsalTestServer } = await buildRehearsalTestServer()
  onTestFinished(closeRehearsalTestServer)
  const { speechProfiles } = await getRehearsalAssetCatalog(app)
  const voiceIds = new Set<string>()
  for (const [profileId, locale, gender] of [
    [VOICE_PROFILE.PORTUGUESE_FEMALE, 'pt-BR', 'female'],
    [VOICE_PROFILE.ENGLISH_FEMALE, 'en-US', 'female'],
    [VOICE_PROFILE.PORTUGUESE_MALE, 'pt-BR', 'male'],
    [VOICE_PROFILE.ENGLISH_MALE, 'en-US', 'male'],
  ] as const) {
    const option = speechProfiles.find((profile) => profile.id === profileId)
    assert.ok(option)
    assert.equal(option.gender, gender)
    assert.equal(option.locale, locale)
    const stored = await findStoredSpeechProfile(app.db, profileId)
    assert.ok(stored.isOk())
    const profile = stored.value
    assert.equal(profile.voiceName, option.voiceName)
    assert.equal(profile.pipeline.locale, locale)
    assert.ok(profile.previewSampleText.trim())
    assert.ok(!voiceIds.has(profile.pipeline.tts.voiceId))
    voiceIds.add(profile.pipeline.tts.voiceId)
    const input = JSON.parse(
      buildStakeholderPromptAuthoringModelInput(
        { ...request, speechProfileId: profileId },
        profile,
      ),
    )
    assert.equal(input.stakeholderVoiceGender, gender)
    assert.equal(input.requiredOutputLanguage, locale)
  }
})
