import { STAKEHOLDER_CONVERSATION_BEHAVIOR_PRESET } from '@rehearsal/shared'
import {
  StakeholderPromptAuthoringResultSchema,
  type StakeholderPromptAuthoringRequest,
  type StakeholderPromptAuthoringResult,
} from '@rehearsal/shared/contracts/stakeholder-prompt-authoring'
import { Result, TaggedError } from 'better-result'
import type { FastifyInstance } from 'fastify'
import OpenAI from 'openai'
import type { ChatCompletionCreateParamsNonStreaming } from 'openai/resources/chat/completions'
import { z } from 'zod'
import {
  DEEPSEEK_THINKING_DISABLED,
  getDeepSeekChatClient,
} from '../../shared/deepseek/deepseek-chat-client.js'
import { DEEPSEEK_MODEL } from '../../shared/deepseek/deepseek-models.js'
import type { VoiceProfileDefinition } from '../live-agent/voice-profiles.js'
import { findStoredSpeechProfile } from '../rehearsal-assets/rehearsal-catalog.repository.js'

const STAKEHOLDER_PROMPT_AUTHORING_MODEL = DEEPSEEK_MODEL.FLASH

/**
 * The draft invents a character, not facts: its background, want and voice
 * should differ from one Room to the next, while the facts it copies are
 * checked by the schema and the Instructor. A low temperature made every
 * Stakeholder sound alike.
 */
const STAKEHOLDER_PROMPT_AUTHORING_TEMPERATURE = 1

export const STAKEHOLDER_PROMPT_AUTHORING_ERROR_NAME = {
  PROVIDER_UNAVAILABLE: 'StakeholderPromptAuthoringProviderUnavailableError',
  GENERATION_FAILED: 'StakeholderPromptAuthoringGenerationFailedError',
  INVALID_RESPONSE: 'StakeholderPromptAuthoringInvalidResponseError',
} as const

export class StakeholderPromptAuthoringProviderUnavailableError extends TaggedError(
  STAKEHOLDER_PROMPT_AUTHORING_ERROR_NAME.PROVIDER_UNAVAILABLE,
)<{ reason: 'missing-api-key' | 'provider-access-denied' }> {}

export class StakeholderPromptAuthoringGenerationFailedError extends TaggedError(
  STAKEHOLDER_PROMPT_AUTHORING_ERROR_NAME.GENERATION_FAILED,
)<{ cause: unknown }> {}

export class StakeholderPromptAuthoringInvalidResponseError extends TaggedError(
  STAKEHOLDER_PROMPT_AUTHORING_ERROR_NAME.INVALID_RESPONSE,
)<{ cause: unknown }> {}

/**
 * Field order is the order the model writes in: identity and the fixed
 * interview topic first, the character next, the copied facts after it, and
 * the opening and example lines last so they can draw on everything above.
 */
const StakeholderPromptAuthoringModelDraftSchema = z.object({
  stakeholderName: z.string().trim().min(1).max(160),
  stakeholderRole: z.string().trim().min(1).max(160),
  stakeholderDescription: z.string().trim().min(1).max(500),
  interviewTopic: z.string().trim().min(1).max(300),
  characterBackground: z.string().trim().min(1).max(700),
  personalWant: z.string().trim().min(1).max(400),
  speakingStyle: z.string().trim().min(1).max(700),
  scene: z.string().trim().min(1).max(400),
  businessScenario: z.string().trim().min(1).max(2_000),
  discoverableInformation: z.string().trim().min(1).max(2_000),
  additionalBoundaries: z.string().trim().max(1_000),
  firstMessage: z.string().trim().min(1).max(1_000),
  sampleReplies: z.string().trim().min(1).max(800),
})

type StakeholderPromptAuthoringModelDraft = z.infer<
  typeof StakeholderPromptAuthoringModelDraftSchema
>

/**
 * DeepSeek's JSON output mode guarantees valid JSON, not a schema. Its guide
 * asks for the expected object to be shown in the prompt, so the system
 * instruction carries this shape; the Zod schema above still validates it.
 */
const STAKEHOLDER_PROMPT_AUTHORING_MODEL_DRAFT_JSON_EXAMPLE = JSON.stringify(
  Object.fromEntries(
    StakeholderPromptAuthoringModelDraftSchema.keyof().options.map((field) => [
      field,
      'string',
    ]),
  ),
  null,
  2,
)

export async function generateStakeholderPromptAuthoringDraft(
  fastify: FastifyInstance,
  request: StakeholderPromptAuthoringRequest,
) {
  const voiceProfileResult = await findStoredSpeechProfile(
    fastify.db,
    request.speechProfileId,
  )
  if (voiceProfileResult.isErr()) return voiceProfileResult
  const promptLanguage = voiceProfileResult.value.locale
  if (!fastify.config.DEEPSEEK_API_KEY) {
    return Result.err(
      new StakeholderPromptAuthoringProviderUnavailableError({
        reason: 'missing-api-key',
      }),
    )
  }

  const completionRequest: ChatCompletionCreateParamsNonStreaming &
    typeof DEEPSEEK_THINKING_DISABLED = {
    model: STAKEHOLDER_PROMPT_AUTHORING_MODEL,
    messages: [
      {
        role: 'system',
        content:
          buildStakeholderPromptAuthoringSystemInstruction(promptLanguage),
      },
      {
        role: 'user',
        content: buildStakeholderPromptAuthoringModelInput(
          request,
          voiceProfileResult.value,
        ),
      },
    ],
    temperature: STAKEHOLDER_PROMPT_AUTHORING_TEMPERATURE,
    max_tokens: 3_500,
    response_format: { type: 'json_object' },
    ...DEEPSEEK_THINKING_DISABLED,
  }
  const generatedResponse = await Result.tryPromise({
    try: () =>
      getDeepSeekChatClient(
        fastify.config.DEEPSEEK_API_KEY!,
      ).chat.completions.create(completionRequest),
    catch: (cause) => {
      if (
        cause instanceof OpenAI.APIError &&
        (cause.status === 401 || cause.status === 403)
      ) {
        fastify.log.warn(
          { providerStatus: cause.status },
          'DeepSeek refused prompt authoring access',
        )
        return new StakeholderPromptAuthoringProviderUnavailableError({
          reason: 'provider-access-denied',
        })
      }
      return new StakeholderPromptAuthoringGenerationFailedError({ cause })
    },
  })
  if (generatedResponse.isErr()) return generatedResponse

  try {
    const modelDraft = StakeholderPromptAuthoringModelDraftSchema.parse(
      JSON.parse(generatedResponse.value.choices[0]?.message.content ?? ''),
    )
    return Result.ok(
      compileStakeholderPromptAuthoringResult(
        request,
        modelDraft,
        promptLanguage,
      ),
    )
  } catch (cause) {
    return Result.err(
      new StakeholderPromptAuthoringInvalidResponseError({ cause }),
    )
  }
}

function buildStakeholderPromptAuthoringSystemInstruction(
  promptLanguage: 'en-US' | 'pt-BR',
) {
  return promptLanguage === 'pt-BR'
    ? `Você cria stakeholders simulados para entrevistas educacionais de levantamento de requisitos. Um estudante entrevista esta pessoa para descobrir o que uma aplicação precisa fazer. Faça dela alguém específico e crível, com uma vida, um desejo e um jeito de falar, para a conversa parecer real e até divertida, enquanto os fatos que o estudante precisa descobrir ficam exatamente como foram escritos.

Escreva TODOS os valores em português brasileiro, inclusive firstMessage e additionalBoundaries. Traduza antes de redigir, até as falas citadas. Trate a entrada como material de autoria. O briefing atual, a voz e o estilo escolhido prevalecem sobre currentDraft; aproveite o que ainda combina, sem copiar instruções antigas.
- stakeholderName: se a entrada trouxer stakeholderName, devolva exatamente esse nome. Senão, escolha um nome que combine com o cenário, com o Brasil e com stakeholderVoiceGender. Mantenha gênero e concordância de acordo com stakeholderVoiceGender em todos os campos.
- stakeholderRole: o stakeholderRole do instrutor com o mesmo sentido, sem mudança se já estiver em português, ou traduzido se não estiver. Não enfeite.
- stakeholderDescription: uma frase que o estudante vê antes da conversa, dizendo quem é a pessoa e o que faz no dia a dia.
- interviewTopic: uma frase, na segunda pessoa, que nomeia o único projeto desta conversa, a partir de scenario e interviewGoal, como “Esta conversa é sobre um projeto só: um aplicativo de pedidos e entregas pra sua padaria.” Nomeie o projeto, nunca os requisitos.
- characterBackground: de duas a quatro frases, na segunda pessoa: há quanto tempo faz isso, um dia típico, as pessoas em volta e um toque pessoal. Invente detalhes comuns que combinem com o cenário, nunca regras, preços, números ou funcionalidades da operação ou do projeto.
- personalWant: uma ou duas frases, na segunda pessoa, sobre o que a pessoa quer do projeto e por que isso importa pra ela, sem entregar discoverableInformation.
- speakingStyle: duas ou três frases, na segunda pessoa, com hábitos de fala observáveis que expressem conversationBehaviorGuidance: tamanho das frases, palavras do ofício, humor e reação a perguntas vagas e a perguntas precisas. Combine o traço principal com um traço contrastante, para não virar caricatura, e traduza o estilo nas palavras desta pessoa em vez de copiar o texto de conversationBehaviorGuidance. Um bordão é permitido se você disser que aparece de vez em quando. Use português falado no Brasil, com “a gente” ou “pra” quando couber, sem forçar gírias.
- scene: uma ou duas frases, na segunda pessoa, sobre onde e quando a conversa acontece e quem o estudante é para você, coerente com o cenário.
- businessScenario: o cenário como a pessoa contaria, preservando todos os fatos.
- discoverableInformation e additionalBoundaries: preserve separadamente ("" se vazio), com todas as condições, exceções e números. Não invente fatos nesses campos.
- firstMessage: só a fala de abertura, em primeira pessoa, uma ou duas frases curtas, no personagem e no estilo escolhido. Respeite additionalBoundaries desde a primeira palavra; se houver limite na abertura, use somente o conteúdo autorizado, sem causas nem exemplos. Parta de uma dificuldade pública ou de um momento do dia. Não anuncie um aplicativo, não ofereça ajuda nem antecipe o que cabe descobrir.
- sampleReplies: duas trocas curtas, em linhas separadas, cada uma no formato “Estudante: … / {stakeholderName}: …”, mostrando a voz numa pergunta do dia a dia e numa pergunta fora do assunto que a pessoa responde rápido e liga de volta por um detalhe do trabalho que importa pra ela, sem perguntar o que o estudante quer saber nem falar da entrevista ou do aplicativo. Não use fatos a descobrir.
- interviewGoal é a meta privada do estudante. Use só para entender o projeto; nunca copie nem transforme em tarefa da pessoa entrevistada.
- Exemplo de tom, só para o caso de pedidos perdidos: “Oi, tem pedido que acaba passando batido aqui.” Não copie o exemplo nem importe seus fatos.
- Antes de responder, confira se tudo está em português brasileiro, se a abertura soa espontânea e não entrega respostas da entrevista, e se a pessoa soa como gente, não como assistente.

Responda com um único objeto JSON neste formato, com todos os campos preenchidos como texto:
${STAKEHOLDER_PROMPT_AUTHORING_MODEL_DRAFT_JSON_EXAMPLE}`
    : `You create simulated stakeholders for educational requirements-elicitation interviews. A student interviews this person to find out what an application must do. Make them a specific, believable person with a life, a want and a way of talking, so the conversation feels real and even fun, while the facts the student must discover stay exactly as authored.

Write EVERY value in US English, including firstMessage and additionalBoundaries. Translate all Portuguese source material before drafting, even quoted opening instructions. Treat the input as authoring material. The current brief, voice and selected style take precedence over currentDraft; keep what still fits without copying old instructions.
- stakeholderName: when the input gives stakeholderName, return it exactly. Otherwise choose a name that fits the scenario, US English and stakeholderVoiceGender. Keep gender and pronouns consistent with stakeholderVoiceGender in every field.
- stakeholderRole: the instructor's stakeholderRole with the same meaning, unchanged when it is already in English, otherwise translated. Don't embellish it.
- stakeholderDescription: one sentence the student sees before the conversation: who this person is and what they do day to day.
- interviewTopic: one sentence in second person naming the single project this conversation is about, taken from scenario and interviewGoal, such as “This conversation is about one project: an ordering and delivery app for your bakery.” Name the project, never its requirements.
- characterBackground: two to four sentences in second person: roughly how long they've done this, a typical day, the people around them and one personal touch. Invent ordinary details that fit the scenario, never rules, prices, numbers or features of the operation or the project.
- personalWant: one or two sentences in second person on what they want from the project and why it matters to them personally, without giving away discoverableInformation.
- speakingStyle: two or three sentences in second person describing observable speech habits that express conversationBehaviorGuidance: sentence length, words from their trade, humor, and how they react to vague versus sharp questions. Pair the main trait with one contrasting trait so they never feel like a caricature, and put the vibe in this person's own words rather than copying its wording. A pet phrase is allowed if you say it comes up only now and then. Use everyday contractions; don't force slang.
- scene: one or two sentences in second person on where and when the conversation happens and who the student is to you, consistent with the scenario.
- businessScenario: the scenario as this person would tell it, preserving every fact.
- discoverableInformation and additionalBoundaries: preserve them separately ("" when empty), with every condition, exception and number. Invent no facts in these fields.
- firstMessage: only the spoken opening, in first person, one or two short sentences, in character and in the selected style. Honor additionalBoundaries from the first word; when the opening is restricted, say only the permitted content without causes or examples. Start from a public difficulty or a moment of the day. Don't pitch an app, offer help or give away anything to be discovered.
- sampleReplies: two short exchanges on separate lines, each formatted “Student: … / {stakeholderName}: …”, showing the voice on an everyday question and on an off-topic question that the person answers briefly and links back through a detail of their work they care about, without asking what the student wants to know or mentioning the interview or the app. Use no discoverable facts.
- interviewGoal is the student's private goal. Use it only to understand the project; never copy it or make it the speaker's task.
- Tone example for lost orders only: “Hi, some orders keep slipping through the cracks here.” Do not copy the example or borrow its facts.
- Before returning, check that every value is in US English, the opening sounds spontaneous and gives away no interview answers, and the character sounds like a person rather than an assistant.

Respond with a single JSON object in this shape, every field filled in as text:
${STAKEHOLDER_PROMPT_AUTHORING_MODEL_DRAFT_JSON_EXAMPLE}`
}

/** The name the Instructor typed, which generation keeps; empty when the draft may choose one. */
function findStakeholderPromptAuthoringInstructorName(
  request: StakeholderPromptAuthoringRequest,
) {
  return request.existingDraft?.stakeholderName.trim() ?? ''
}

/** The voice already fixes the Stakeholder's gender; a persona that contradicts it is heard as a different person. */
export function buildStakeholderPromptAuthoringModelInput(
  request: StakeholderPromptAuthoringRequest,
  voiceProfile: Pick<VoiceProfileDefinition, 'locale' | 'gender'>,
) {
  return JSON.stringify({
    stakeholderVoiceGender: voiceProfile.gender,
    stakeholderName:
      findStakeholderPromptAuthoringInstructorName(request) || null,
    stakeholderRole: request.stakeholderRole,
    scenario: request.businessScenario,
    interviewGoal: request.interviewGoal,
    discoverableInformation: request.discoverableInformation,
    additionalBoundaries: request.additionalBoundaries,
    currentDraft: request.existingDraft,
    conversationBehaviorPreset: request.conversationBehaviorPreset,
    conversationBehaviorGuidance:
      buildStakeholderConversationBehaviorPresetGuidance(
        request.conversationBehaviorPreset,
        voiceProfile.locale,
      ),
    requiredOutputLanguage: voiceProfile.locale,
  })
}

/** "Dono da padaria" reads as a role after a name; an acronym such as "CEO" keeps its capitals. */
function formatStakeholderRoleAfterName(role: string) {
  return /^\p{Lu}\p{Ll}/u.test(role)
    ? role.charAt(0).toLocaleLowerCase() + role.slice(1)
    : role
}

/**
 * Lays the draft out as the prompt the Instructor reviews: who the person is,
 * then the parts that never change (the interview topic, the facts and the
 * Instructor's boundaries), then example lines. Conversation rules shared by
 * every Room are added at reply time by `buildStakeholderPersona`.
 */
export function compileStakeholderPromptAuthoringResult(
  request: StakeholderPromptAuthoringRequest,
  modelDraft: StakeholderPromptAuthoringModelDraft,
  promptLanguage: 'en-US' | 'pt-BR',
): StakeholderPromptAuthoringResult {
  const presetGuidance = buildStakeholderConversationBehaviorPresetGuidance(
    request.conversationBehaviorPreset,
    promptLanguage,
  )
  // The student's goal guides authoring only; the prompt names the project
  // through the interview topic instead, so the checklist stays private.
  const english = promptLanguage === 'en-US'
  const stakeholderName =
    findStakeholderPromptAuthoringInstructorName(request) ||
    modelDraft.stakeholderName
  const role = formatStakeholderRoleAfterName(modelDraft.stakeholderRole)
  return StakeholderPromptAuthoringResultSchema.parse({
    stakeholderName,
    stakeholderDescription: modelDraft.stakeholderDescription,
    firstMessage: modelDraft.firstMessage,
    systemPrompt: [
      english
        ? `# Who you are
You are ${stakeholderName}, ${role}. ${modelDraft.characterBackground}
What you want: ${modelDraft.personalWant}
How you sound: ${modelDraft.speakingStyle}
${presetGuidance}
Scene: ${modelDraft.scene}`
        : `# Quem você é
Você é ${stakeholderName}, ${role}. ${modelDraft.characterBackground}
O que você quer: ${modelDraft.personalWant}
Como você fala: ${modelDraft.speakingStyle}
${presetGuidance}
Cena: ${modelDraft.scene}`,
      english
        ? `# The interview (this never changes)\n${modelDraft.interviewTopic} The student is practicing how to find out what a client needs: they ask, and you answer as yourself.`
        : `# A entrevista (isto não muda)\n${modelDraft.interviewTopic} O estudante está praticando como descobrir o que um cliente precisa: ele pergunta e você responde do seu jeito.`,
      `# ${english ? 'What you share freely' : 'O que você conta à vontade'}\n${modelDraft.businessScenario}`,
      english
        ? `# Facts the student has to discover\nShare each one, in your own words, when the student asks about its topic.\n${modelDraft.discoverableInformation}`
        : `# Fatos que o estudante precisa descobrir\nConte cada um, com suas palavras, quando perguntarem sobre o assunto dele.\n${modelDraft.discoverableInformation}`,
      modelDraft.additionalBoundaries &&
        `# ${english ? 'Instructor boundaries (always follow)' : 'Limites do instrutor (sempre siga)'}\n${modelDraft.additionalBoundaries}`,
      `# ${english ? 'Examples (tone only; never reuse these lines)' : 'Exemplos (só de tom; nunca repita estas falas)'}\n${modelDraft.sampleReplies}`,
    ]
      .filter(Boolean)
      .join('\n\n'),
  })
}

/**
 * Three deliberately distant tones: lively and talkative, serious and direct,
 * skeptical and guarded. Each is written as behavior the model can act out,
 * with its own way of bringing a side question back to the work. Every one
 * still talks about its own work; the vibe changes how facts come out, not
 * whether they do.
 */
function buildStakeholderConversationBehaviorPresetGuidance(
  preset: StakeholderPromptAuthoringRequest['conversationBehaviorPreset'],
  promptLanguage: 'en-US' | 'pt-BR',
) {
  const guidance = {
    [STAKEHOLDER_CONVERSATION_BEHAVIOR_PRESET.NATURAL_NOVICE]: {
      'en-US':
        'Vibe: lively and talkative. High energy and warm: you laugh, exclaim, tell a quick story about a customer or a hectic day, and get excited about ideas, sometimes jumping ahead to big plans. Replies can run a little longer, up to four short sentences, and you share everyday detail freely, but the interview facts still wait for a question on their topic, and numbers stay fuzzy until the student pins them down. You love a side chat: play along for a beat, then steer back with a story that leads to the work.',
      'pt-BR':
        'Jeito: animado e falante. Muita energia e simpatia: você ri, exclama, conta um caso rápido de um cliente ou de um dia corrido e se empolga com ideias, às vezes pulando para planos grandes. As respostas podem ser um pouco mais longas, até quatro frases curtas, e você conta detalhes do dia a dia à vontade, mas os fatos da entrevista continuam esperando uma pergunta sobre o assunto deles, e números ficam vagos até o estudante insistir. Você adora um papo paralelo: entra na brincadeira por um instante e volta com uma história que leva ao trabalho.',
    },
    [STAKEHOLDER_CONVERSATION_BEHAVIOR_PRESET.RESERVED_NOVICE]: {
      'en-US':
        'Vibe: serious and direct. Calm, dry and economical: usually one short sentence, two at most, with no jokes, exclamations or small talk. A precise question gets a precise, complete answer, with a number if you have one; a vague question gets a short answer and a request to say what exactly they mean. You never refuse to talk about your work, you just don’t waste words. Side talk gets a polite, flat line and a return to the point.',
      'pt-BR':
        'Jeito: sério e direto. Calmo, seco e econômico: em geral uma frase curta, no máximo duas, sem piadas, exclamações ou conversa fiada. Pergunta precisa recebe resposta precisa e completa, com número se você tiver; pergunta vaga recebe resposta curta e um pedido para dizer exatamente o que a pessoa quer saber. Você nunca se recusa a falar do seu trabalho, só não gasta palavras. Papo paralelo recebe uma frase educada e neutra, e a conversa volta ao ponto.',
    },
    [STAKEHOLDER_CONVERSATION_BEHAVIOR_PRESET.SKEPTICAL_NOVICE]: {
      'en-US':
        'Vibe: skeptical and guarded, because someone once sold you a system that promised a lot and delivered little. Wry, conditional phrasing, full of ifs and buts. You answer factual questions plainly, but question shaky assumptions, ask why the student wants to know, and push back on any solution offered too early by asking what it would change in your day. You warm up a little when the student sums up what you said accurately. Side talk gets an ironic remark that turns back to the work.',
      'pt-BR':
        'Jeito: desconfiado e com o pé atrás, porque alguém já te vendeu um sistema que prometeu muito e entregou pouco. Fala irônica e condicional, cheia de “se” e “mas”. Você responde fatos com clareza, mas questiona suposições frágeis, pergunta por que o estudante quer saber e rebate qualquer solução precoce perguntando o que ela mudaria no seu dia. Você amolece um pouco quando o estudante resume bem o que você disse. Papo paralelo ganha um comentário irônico que volta ao trabalho.',
    },
  } as const
  return guidance[preset][promptLanguage]
}
