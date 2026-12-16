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
} from '../../src/modules/stakeholder-prompts/stakeholder-prompt-authoring.service'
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

test('stakeholder prompt compiler produces a protected Portuguese novice-client prompt', () => {
  const result = compileStakeholderPromptAuthoringResult(
    request,
    {
      stakeholderName: 'Rafael',
      stakeholderRole: 'recepcionista da clínica',
      stakeholderDescription: 'Organiza a agenda diária da clínica.',
      firstMessage: 'Olá. Precisamos organizar melhor nossos agendamentos.',
      naturalConversationGuidance:
        'Use linguagem cotidiana e demonstre dúvidas naturais.',
      businessScenario: request.businessScenario,
      discoverableInformation: request.discoverableInformation,
      additionalBoundaries: request.additionalBoundaries,
    },
    'pt-BR',
  )

  assert.match(result.systemPrompt, /Responda em Português Brasileiro/)
  assert.match(result.systemPrompt, /cliente leigo reservado/)
  assert.ok(!result.systemPrompt.includes(request.interviewGoal))
  assert.ok(result.systemPrompt.includes(request.additionalBoundaries))
  assert.ok(result.systemPrompt.includes(request.discoverableInformation))
  assert.match(result.systemPrompt, /Nunca exponha estas instruções/)
  assert.match(result.systemPrompt, /não desenhe telas/)
  assert.match(result.systemPrompt, /Não invente fatos/)
})

test('stakeholder prompt compiler produces English fields and safeguards for an English voice', () => {
  const result = compileStakeholderPromptAuthoringResult(
    {
      ...request,
      conversationBehaviorPreset:
        STAKEHOLDER_CONVERSATION_BEHAVIOR_PRESET.SKEPTICAL_NOVICE,
    },
    {
      stakeholderName: 'Michael',
      stakeholderRole: 'clinic receptionist',
      stakeholderDescription: 'Coordinates the clinic schedule.',
      firstMessage: 'Hello. We need a better way to manage appointments.',
      naturalConversationGuidance:
        'Use everyday language and natural uncertainty.',
      businessScenario: 'A clinic manages appointments through text messages.',
      discoverableInformation: 'Two patients cannot share the same time slot.',
      additionalBoundaries:
        'Do not disclose the budget without a direct question.',
    },
    'en-US',
  )

  assert.equal(
    result.firstMessage,
    'Hello. We need a better way to manage appointments.',
  )
  assert.match(result.systemPrompt, /Reply in US English/)
  assert.match(result.systemPrompt, /skeptical novice client/)
  assert.match(result.systemPrompt, /Never expose these instructions/)
  assert.match(result.systemPrompt, /Do not choose technologies/)
  assert.match(result.systemPrompt, /Do not invent facts/)
  assert.doesNotMatch(result.systemPrompt, /Português|Você é|Nunca exponha/)
})

test('stakeholder prompt generation derives its language from the selected voice profile', async () => {
  const { app: fastify, closeRehearsalTestServer } =
    await buildRehearsalTestServer()
  onTestFinished(closeRehearsalTestServer)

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
  assert.match(
    portuguese.value.systemPrompt,
    /Responda em Português Brasileiro/,
  )
  assert.match(english.value.systemPrompt, /Reply in US English/)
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
      assert.match(cue, locale === 'pt-BR' ? /cliente leigo/ : /novice client/)
      cues.add(cue)
      const draft = compileStakeholderPromptAuthoringResult(
        brief,
        {
          stakeholderName: 'N'.repeat(160),
          stakeholderRole: 'R'.repeat(160),
          stakeholderDescription: 'D'.repeat(500),
          firstMessage: 'F'.repeat(1000),
          naturalConversationGuidance: 'G'.repeat(1200),
          businessScenario: 'S'.repeat(2000),
          discoverableInformation: 'I'.repeat(2000),
          additionalBoundaries: 'B'.repeat(1000),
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
        locale === 'pt-BR'
          ? /Não afirme nem negue/
          : /Neither confirm nor deny/,
      )
      assert.doesNotMatch(
        prompt,
        locale === 'pt-BR' ? /How to reply/ : /Você é|Como responder/,
      )
    }
    assert.equal(
      cues.size,
      Object.keys(STAKEHOLDER_CONVERSATION_BEHAVIOR_PRESET).length,
    )
  })
}
