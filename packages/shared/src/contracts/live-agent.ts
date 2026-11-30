import { z } from "zod";
import {
  LIVE_AGENT_FAILURE_CODE,
  LiveAgentFailureStageSchema,
  LiveAgentPipelineFailureCodeSchema,
} from "../types/live-agent.js";
import { RehearsalLifecycleStateSchema } from "../types/lifecycle.js";
import {
  RehearsalMessageRoleSchema,
  RehearsalSpokenMessageRoleSchema,
  RehearsalTypedMessageClientIdSchema,
} from "../types/rehearsal-message.js";
import { defineDomainHttpErrorResponseSchema } from "./http-error.js";

export const LiveAgentBrowserSessionSchema = z.object({
  liveSessionId: z.string().min(1),
  url: z.string().min(1),
  token: z.string().min(1),
  roomName: z.string().min(1),
  participantIdentity: z.string().min(1),
});
export type LiveAgentBrowserSession = z.infer<
  typeof LiveAgentBrowserSessionSchema
>;

/** The providers a recorded speech pipeline can name; one adapter exists for each. */
export const LIVE_AGENT_SPEECH_PROVIDER = {
  DEEPGRAM: "deepgram",
  DEEPSEEK: "deepseek",
  FISH: "fish",
} as const;

/** Same-provider retry budget for one pipeline stage; never a switch to another provider or model. */
export const LiveAgentProviderConnectionSchema = z.strictObject({
  timeoutMs: z.number().int().positive(),
  maxRetry: z.number().int().nonnegative(),
  retryIntervalMs: z.number().int().nonnegative(),
});

/**
 * One complete speech pipeline: the selected provider and settings of every
 * stage. It names what runs; it is not a fallback graph.
 */
export const LiveAgentSpeechPipelineSchema = z.strictObject({
  locale: z.enum(["en-US", "pt-BR"]),
  stt: z.strictObject({
    provider: z.literal(LIVE_AGENT_SPEECH_PROVIDER.DEEPGRAM),
    model: z.string().min(1),
    languageHint: z.enum(["en", "pt"]),
    connection: LiveAgentProviderConnectionSchema,
  }),
  llm: z.strictObject({
    provider: z.literal(LIVE_AGENT_SPEECH_PROVIDER.DEEPSEEK),
    model: z.string().min(1),
    thinking: z.literal("disabled"),
    /** `null` leaves the reply length to the provider and the persona prompt. */
    maxCompletionTokens: z.number().int().positive().nullable(),
    connection: LiveAgentProviderConnectionSchema,
  }),
  tts: z.discriminatedUnion("provider", [
    z.strictObject({
      provider: z.literal(LIVE_AGENT_SPEECH_PROVIDER.FISH),
      model: z.string().min(1),
      voiceId: z.string().min(1),
      connection: LiveAgentProviderConnectionSchema,
    }),
  ]),
  turnHandling: z.strictObject({
    turnDetection: z.literal("stt"),
    interruption: z.literal("vad"),
    preemptiveGeneration: z.boolean(),
    /** Consecutive unrecoverable stage errors before the SDK closes the session. */
    maxUnrecoverableErrors: z.number().int().positive(),
  }),
});
export type LiveAgentSpeechPipeline = z.infer<
  typeof LiveAgentSpeechPipelineSchema
>;

/**
 * The immutable setup recorded when a live-session attempt is created. Profile
 * and catalog edits change only later attempts.
 */
export const LiveAgentSpeechPipelineSetupSchema = z.strictObject({
  profileId: z.string().min(1),
  profileVersion: z.number().int().positive(),
  pipeline: LiveAgentSpeechPipelineSchema,
});
export type LiveAgentSpeechPipelineSetup = z.infer<
  typeof LiveAgentSpeechPipelineSetupSchema
>;

export const LiveAgentTranscriptEntrySchema = z.object({
  sequence: z.number().int().nonnegative(),
  role: RehearsalMessageRoleSchema,
  content: z.string(),
  createdAt: z.iso.datetime(),
});

export const LiveAgentSessionContextSchema = z.object({
  rehearsalId: z.string().min(1),
  interactionOpen: z.boolean(),
  lifecycleState: RehearsalLifecycleStateSchema,
  stakeholder: z.object({
    name: z.string(),
    description: z.string().nullable(),
    systemPrompt: z.string(),
    firstMessage: z.string(),
  }),
  liveSessionId: z.string().min(1),
  setup: LiveAgentSpeechPipelineSetupSchema,
  transcript: z.array(LiveAgentTranscriptEntrySchema),
  openingRecorded: z.boolean(),
});
export type LiveAgentSessionContext = z.infer<
  typeof LiveAgentSessionContextSchema
>;

export const LiveAgentTranscriptAppendResultSchema = z.object({
  sequence: z.number().int().nonnegative(),
  interactionOpen: z.boolean(),
  lifecycleState: RehearsalLifecycleStateSchema,
});

export const LiveAgentTranscriptAppendCommandSchema = z.strictObject({
  role: RehearsalSpokenMessageRoleSchema,
  content: z.string().trim().min(1).max(10_000),
  modality: z.enum(["text", "voice"]),
  purpose: z.enum(["opening", "turn"]),
  agentEventId: z.string().min(1).max(200),
  /** Present for a typed Student turn; appending the same id twice stores it once. */
  clientMessageId: RehearsalTypedMessageClientIdSchema.optional(),
});
export type LiveAgentTranscriptAppendCommand = z.infer<
  typeof LiveAgentTranscriptAppendCommandSchema
>;
export type LiveAgentTranscriptAppendResult = z.infer<
  typeof LiveAgentTranscriptAppendResultSchema
>;

/**
 * The Agent's terminal failure, reported once per live-session attempt. Provider
 * details stay in Agent logs under the correlation id.
 */
export const LiveAgentFailureReportCommandSchema = z.strictObject({
  stage: LiveAgentFailureStageSchema,
  code: LiveAgentPipelineFailureCodeSchema,
  outputStarted: z.boolean(),
  correlationId: z.uuid(),
});
export type LiveAgentFailureReportCommand = z.infer<
  typeof LiveAgentFailureReportCommandSchema
>;

/** Package versions the Agent ran the attempt with, keyed by package name. */
export const LiveAgentRuntimeReportCommandSchema = z.strictObject({
  packages: z
    .record(z.string().min(1).max(100), z.string().min(1).max(100))
    .refine(
      (packages) => Object.keys(packages).length <= 32,
      "too many runtime packages",
    ),
});
export type LiveAgentRuntimeReportCommand = z.infer<
  typeof LiveAgentRuntimeReportCommandSchema
>;

/** Whether a report was stored; a repeated report for the same attempt is not. */
export const LiveAgentReportResultSchema = z.object({
  recorded: z.boolean(),
});

/**
 * Opens or resumes the Rehearsal's live session. A deliberate retry names the
 * attempt it gives up on, which ends it and records a new attempt instead of
 * reattaching to a room the Agent has left.
 */
export const LiveAgentAttachmentCommandSchema = z.strictObject({
  replaceLiveSessionId: z.string().min(1).optional(),
});
export type LiveAgentAttachmentCommand = z.infer<
  typeof LiveAgentAttachmentCommandSchema
>;

export const LiveAgentHttpErrorResponseSchema = z.discriminatedUnion("code", [
  defineDomainHttpErrorResponseSchema(
    LIVE_AGENT_FAILURE_CODE.SERVICE_UNAVAILABLE,
    {},
  ),
]);
export type LiveAgentHttpErrorResponse = z.infer<
  typeof LiveAgentHttpErrorResponseSchema
>;
