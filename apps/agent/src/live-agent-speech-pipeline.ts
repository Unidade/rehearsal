import type { APIConnectOptions, voice } from '@livekit/agents';
import * as deepgram from '@livekit/agents-plugin-deepgram';
import * as fishaudio from '@livekit/agents-plugin-fishaudio';
import type * as silero from '@livekit/agents-plugin-silero';
import {
  LIVE_AGENT_SPEECH_PROVIDER,
  type LiveAgentSpeechPipeline,
} from '@rehearsal/shared/contracts/live-agent';
import { createLiveAgentDeepSeekLanguageModel } from './live-agent-language-model.ts';

import type { createSttDiagnostics } from './live-agent-stt-diagnostics.ts';

type SttDiagnostics = ReturnType<typeof createSttDiagnostics>;

export class ObservedFlux extends deepgram.STTv2 {
  diagnostics?: SttDiagnostics;

  override stream(options?: Parameters<deepgram.STTv2['stream']>[0]) {
    const create = () => super.stream(options);
    return this.diagnostics ? this.diagnostics.openStream(create) : create();
  }
}

type LiveAgentProviderConnection = LiveAgentSpeechPipeline['llm']['connection'];

function toLiveKitConnectOptions(connection: LiveAgentProviderConnection): APIConnectOptions {
  return {
    timeoutMs: connection.timeoutMs,
    maxRetry: connection.maxRetry,
    retryIntervalMs: connection.retryIntervalMs,
  };
}

function createLiveAgentSpeechToText(
  stt: LiveAgentSpeechPipeline['stt'],
  locale: LiveAgentSpeechPipeline['locale'],
  diagnostics?: SttDiagnostics,
) {
  switch (stt.provider) {
    case LIVE_AGENT_SPEECH_PROVIDER.DEEPGRAM: {
      const flux = new ObservedFlux({
        model: stt.model,
        // Flux v2 does not send `language` to Deepgram. The multilingual
        // endpoint accepts `language_hint`, exposed by the plugin as this
        // array, so ASR stays in the language recorded for the attempt.
        languageHint: [stt.languageHint],
        language: locale,
      });
      if (diagnostics) flux.diagnostics = diagnostics;
      return flux;
    }
  }
}

function createLiveAgentLanguageModel(
  llm: LiveAgentSpeechPipeline['llm'],
  credentials: LiveAgentSpeechPipelineCredentials,
) {
  switch (llm.provider) {
    case LIVE_AGENT_SPEECH_PROVIDER.DEEPSEEK:
      // `thinking: 'disabled'` is the only value the contract admits; the
      // DeepSeek adapter sends it on every request.
      return createLiveAgentDeepSeekLanguageModel({
        model: llm.model,
        apiKey: credentials.deepSeekApiKey,
        ...(llm.maxCompletionTokens === null
          ? {}
          : { maxCompletionTokens: llm.maxCompletionTokens }),
      });
  }
}

function createLiveAgentTextToSpeech(tts: LiveAgentSpeechPipeline['tts']) {
  switch (tts.provider) {
    case LIVE_AGENT_SPEECH_PROVIDER.FISH:
      return new fishaudio.TTS({ model: tts.model, voiceId: tts.voiceId });
  }
}

export interface LiveAgentSpeechPipelineCredentials {
  deepSeekApiKey: string;
}

/**
 * Builds every stage of the attempt's recorded pipeline. Nothing here chooses
 * a provider or a model: each stage is exactly what the API recorded, and an
 * unknown provider fails to type-check rather than falling back to another.
 */
export function createLiveAgentSpeechPipeline(
  pipeline: LiveAgentSpeechPipeline,
  options: {
    diagnostics?: SttDiagnostics;
    vad: silero.VAD;
    credentials: LiveAgentSpeechPipelineCredentials;
  },
) {
  return {
    llm: createLiveAgentLanguageModel(pipeline.llm, options.credentials),
    sessionOptions: {
      // Loaded in `prewarm`, so this is a reference to an already-resident
      // model rather than a load.
      vad: options.vad,
      // Diagnostic event only. This does not cancel speech or change retry budgets.
      transcriptionTimeout: 5000,
      stt: createLiveAgentSpeechToText(pipeline.stt, pipeline.locale, options.diagnostics),
      tts: createLiveAgentTextToSpeech(pipeline.tts),
      turnHandling: {
        turnDetection: pipeline.turnHandling.turnDetection,
        interruption: { mode: pipeline.turnHandling.interruption },
        preemptiveGeneration: { enabled: pipeline.turnHandling.preemptiveGeneration },
      },
      // Same-provider retries only, with the budget the setup records. The
      // installed defaults would otherwise apply silently.
      connOptions: {
        sttConnOptions: toLiveKitConnectOptions(pipeline.stt.connection),
        llmConnOptions: toLiveKitConnectOptions(pipeline.llm.connection),
        ttsConnOptions: toLiveKitConnectOptions(pipeline.tts.connection),
        maxUnrecoverableErrors: pipeline.turnHandling.maxUnrecoverableErrors,
      },
      expressive: true,
    } satisfies voice.AgentSessionOptions,
  };
}
