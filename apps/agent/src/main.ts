import { buildLiveAgentTranscriptCommand } from './live-agent-transcript.ts';
import { createLiveAgentTranscriptTurnOrder } from './live-agent-transcript-order.ts';
import {
  createLiveAgentTranscriptWriter,
  LIVE_AGENT_TRANSCRIPT_APPEND_OUTCOME,
} from './live-agent-transcript-writer.ts';
import type {
  LiveAgentTranscriptAppendCommand,
  LiveAgentTranscriptAppendResult,
} from '@rehearsal/shared/contracts/live-agent';
import { ServerOptions, cli, defineAgent, voice } from '@livekit/agents';
import {
  LIVE_AGENT_FAILURE_ATTRIBUTE,
  LIVE_AGENT_SPEECH_ATTRIBUTE,
  LIVE_AGENT_FAILURE_CODE,
  LIVE_AGENT_FAILURE_STAGE,
  REHEARSAL_MESSAGE_ROLE,
  REHEARSAL_TYPED_MESSAGE_PERSISTED_TOPIC,
  serializeLiveAgentFailure,
  type LiveAgentFailureStage,
  type LiveAgentPipelineFailureCode,
} from '@rehearsal/shared';
import * as silero from '@livekit/agents-plugin-silero';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createLiveAgent } from './agent.ts';
import {
  appendLiveAgentTranscriptMessage,
  isLiveAgentSessionRevoked,
  readLiveAgentSessionContext,
  reportLiveAgentFailure,
  reportLiveAgentRuntime,
} from './api-client.ts';
import {
  assertLiveAgentStartupEnvironment,
  DEEPSEEK_API_KEY_VARIABLE,
  findLiveAgentSessionEnvironmentGap,
} from './environment.ts';
import { parseLiveAgentJobMetadata } from './job-metadata.ts';
import {
  classifyLiveAgentPipelineFailure,
  resolveLiveAgentFailureStage,
} from './live-agent-failure.ts';
import {
  LIVE_AGENT_GREETING_PLAYBACK_WAIT_MS,
  listenForLiveAgentStudentPlayback,
  speakLiveAgentGreetingOnceStudentCanHear,
} from './live-agent-greeting.ts';
import {
  answerLiveAgentTypedInput,
  readLiveAgentTypedMessageClientId,
} from './live-agent-typed-input.ts';
import { readLiveAgentRuntimePackages } from './live-agent-runtime.ts';
import { LIVE_AGENT_ROOM_OUTPUT_OPTIONS } from './live-agent-session-options.ts';
import { createLiveAgentSpeechPipeline } from './live-agent-speech-pipeline.ts';
import { createSessionMetrics } from './session-metrics.ts';
import {
  createSttDiagnostics,
  installSttRequestObserver,
  observeSttLogLine,
} from './live-agent-stt-diagnostics.ts';
import { installLiveAgentLogRedaction } from './live-agent-log-redaction.ts';
import { installUncaughtExceptionGuard } from './tts-queue-race.ts';

// No env file is read here. The `dev` and `start` scripts wrap this process in
// `dotenvx run`, which layers .env.local over .env over the repository root
// .env — first file wins — and decrypts the credentials in the root one on the
// way through. In the image there are no env files at all: compose injects the
// variables directly, and the Dockerfile runs this entrypoint unwrapped.
//
// Doing it that way rather than in code keeps one loader per plane and makes
// the layering visible in package.json, where the API's is too.
// Each job process loads this module too, so its SDK log lines are covered.
installSttRequestObserver();
installLiveAgentLogRedaction(process.stdout, observeSttLogLine);
assertLiveAgentStartupEnvironment();
installUncaughtExceptionGuard();

/**
 * The Agent worker registers under this name, so LiveKit dispatches it only
 * where the API explicitly asked for it. An unnamed worker is dispatched to
 * every room in the project automatically, which would put an Agent in rooms
 * that were never admitted through the Rehearsal lifecycle.
 */
const LIVE_AGENT_NAME = 'tcc-agent';

/**
 * How long a closing attempt waits for transcript writes it already queued. A
 * stalled API must not hold the failure report or worker shutdown; turns still
 * unwritten when the wait ends are counted in the close metrics.
 */
const LIVE_AGENT_TRANSCRIPT_DRAIN_TIMEOUT_MS = 12_000;

/** One conversation turn waiting to be written, in conversation order. */
type LiveAgentTranscriptTurn = {
  createdAt: number;
  transcriptCommand: LiveAgentTranscriptAppendCommand;
  clientMessageId: string | undefined;
};

export default defineAgent({
  /**
   * Silero is loaded once per worker process, before any job is assigned, and
   * reused by every session that process goes on to run. Constructing it
   * inside `entry` instead would put an ONNX model load on the path between
   * the Student pressing Start and the Stakeholder's first word.
   */
  prewarm: async (proc) => {
    proc.userData.vad = await silero.VAD.load();
  },
  entry: async (ctx) => {
    // The credential comes from the job dispatch, not from room metadata: room
    // metadata is broadcast to every participant, the Student's browser
    // included, so a secret placed there would be readable by the Student.
    const jobMetadata = parseLiveAgentJobMetadata(ctx.job.metadata);
    if (!jobMetadata) {
      console.warn(
        `room ${ctx.room.name}: no live agent session in the job metadata, refusing the job`,
      );
      ctx.shutdown('missing live agent session');
      return;
    }
    const { liveAgentSessionToken } = jobMetadata;

    /**
     * The attempt's one terminal failure path. The browser learns a stable
     * code and stage through the Agent participant; the API records it
     * against the attempt's setup with whether the reply had started, then
     * ends the attempt. Only bounded failure codes reach the log. The Agent never switches provider, model, or mode.
     */
    let attemptFailed = false;
    let attemptFailure:
      | { correlationId: string; stage: LiveAgentFailureStage; code: LiveAgentPipelineFailureCode }
      | undefined;
    let interactionClosed = false;
    let replyOutputStarted = false;
    /**
     * Where each turn's latency went and how every transcript write ended. It is
     * folded in place and read once, at close, so measuring makes no API call.
     */
    const sessionMetrics = createSessionMetrics();
    /**
     * Turns are written one at a time, so two appends are never in flight and
     * the transcript keeps the conversation's order. The writer is declared
     * before the failure path that drains it; its appends only run once the
     * session is up, after the session context has been read.
     */
    const transcriptWriter = createLiveAgentTranscriptWriter<LiveAgentTranscriptTurn>({
      appendTurn: async ({ transcriptCommand, clientMessageId }) => {
        let result: LiveAgentTranscriptAppendResult;
        try {
          result = await appendLiveAgentTranscriptMessage(liveAgentSessionToken, transcriptCommand);
        } catch (error) {
          if (isLiveAgentSessionRevoked(error)) {
            closeConversation('live agent session was revoked');
            return LIVE_AGENT_TRANSCRIPT_APPEND_OUTCOME.REVOKED;
          }
          throw error;
        }
        // The API's answer is the proof the typed turn is stored Evidence;
        // the Student's browser shows it as saved only on this signal or on
        // a snapshot that contains the id. A lost signal leaves it unconfirmed.
        if (clientMessageId) {
          void ctx.room.localParticipant
            ?.sendText(clientMessageId, {
              topic: REHEARSAL_TYPED_MESSAGE_PERSISTED_TOPIC,
              destinationIdentities: [jobMetadata.participantIdentity],
            })
            .catch(() => {
              console.error(
                `rehearsal ${jobMetadata.rehearsalId}: could not acknowledge a stored typed message`,
              );
            });
        }
        // The response is how the Agent learns that Stop happened, or that
        // the conversation timer ran out, while it was mid-turn.
        if (!result.interactionOpen) closeConversation(`rehearsal is ${result.lifecycleState}`);
        return LIVE_AGENT_TRANSCRIPT_APPEND_OUTCOME.STORED;
      },
      onAppendFailed: (error) => {
        // Evidence would be lost silently if the conversation went on, so the
        // loss ends the attempt as an explicit failure. Not awaited: the
        // failure path itself drains the writer.
        void failLiveAgentAttempt(
          LIVE_AGENT_FAILURE_STAGE.TRANSCRIPT_PERSISTENCE,
          LIVE_AGENT_FAILURE_CODE.TRANSCRIPT_PERSISTENCE_FAILED,
          error,
        );
      },
      observeAppend: (observation) => sessionMetrics.recordTranscriptAppend(observation),
      observeSkippedTurn: () => sessionMetrics.recordTranscriptTurnSkipped(),
      drainTimeoutMs: LIVE_AGENT_TRANSCRIPT_DRAIN_TIMEOUT_MS,
    });
    // Created here so the failure path can release held turns.
    const transcriptTurnOrder = createLiveAgentTranscriptTurnOrder<LiveAgentTranscriptTurn>(
      (turn) => transcriptWriter.enqueue(turn),
    );
    /** Releases turns held for ordering, then waits a bounded time for queued writes. */
    const drainTranscriptWrites = async () => {
      transcriptTurnOrder.beginDrain();
      const { unsettledTurns } = await transcriptWriter.drain();
      sessionMetrics.recordUnsettledTranscriptTurns(unsettledTurns);
      if (unsettledTurns > 0) {
        console.error(
          JSON.stringify({
            msg: 'live agent transcript turns left unwritten',
            rehearsalId: jobMetadata.rehearsalId,
            liveSessionId: jobMetadata.liveSessionId,
            unsettledTurns,
          }),
        );
      }
    };

    const closeConversation = (reason: string) => {
      if (interactionClosed) return;
      interactionClosed = true;
      console.log(`rehearsal ${jobMetadata.rehearsalId}: ${reason}, ending the session`);
      ctx.shutdown(reason);
    };

    const failLiveAgentAttempt = async (
      stage: LiveAgentFailureStage,
      code: LiveAgentPipelineFailureCode,
      _error: unknown,
    ) => {
      if (attemptFailed) return;
      attemptFailed = true;
      const correlationId = randomUUID();
      attemptFailure = { correlationId, stage, code };
      console.error(
        JSON.stringify({
          msg: 'live agent attempt failed',
          correlationId,
          rehearsalId: jobMetadata.rehearsalId,
          liveSessionId: jobMetadata.liveSessionId,
          stage,
          code,
          outputStarted: replyOutputStarted,
        }),
      );
      try {
        if (!ctx.room.isConnected) await ctx.connect();
        await ctx.room.localParticipant?.setAttributes({
          [LIVE_AGENT_FAILURE_ATTRIBUTE]: serializeLiveAgentFailure({ code, stage, correlationId }),
        });
      } catch {
        console.error(`live agent failure ${correlationId}: could not tell the browser`);
      }
      // Turns already spoken are stored before the attempt's token is revoked,
      // within the drain bound.
      await drainTranscriptWrites();
      try {
        await reportLiveAgentFailure(liveAgentSessionToken, {
          stage,
          code,
          outputStarted: replyOutputStarted,
          correlationId,
        });
      } catch {
        console.error(`live agent failure ${correlationId}: could not record it`);
      }
      closeConversation(`live agent failed: ${code}`);
    };

    // Checked per job rather than at startup: a worker with LiveKit credentials
    // but no Deepgram key still registers, and says exactly what is missing
    // against the Rehearsal that needed it.
    const environmentGap = findLiveAgentSessionEnvironmentGap();
    if (environmentGap) {
      await failLiveAgentAttempt(
        LIVE_AGENT_FAILURE_STAGE.STARTUP,
        LIVE_AGENT_FAILURE_CODE.STARTUP_FAILED,
        new Error(environmentGap),
      );
      return;
    }

    // The API is the authority on whether this conversation may happen at all.
    // A Rehearsal whose Room is archived or whose conversation phase has
    // closed reports `interactionOpen: false` here, and no session is ever
    // started for it.
    let context;
    try {
      context = await readLiveAgentSessionContext(liveAgentSessionToken);
    } catch {
      console.error(`rehearsal ${jobMetadata.rehearsalId}: could not read the live agent session`);
      ctx.shutdown('live agent session unavailable');
      return;
    }
    if (!context.interactionOpen) {
      console.log(
        `rehearsal ${context.rehearsalId}: read-only in state ${context.lifecycleState}, refusing the job`,
      );
      ctx.shutdown('rehearsal is read-only');
      return;
    }
    const { setup } = context;
    void reportLiveAgentRuntime(liveAgentSessionToken, {
      packages: readLiveAgentRuntimePackages(),
    }).catch(() => {
      console.error(`rehearsal ${context.rehearsalId}: could not record the Agent runtime`);
    });

    const sttDiagnostics = createSttDiagnostics(context.liveSessionId);
    let speechPipeline;
    try {
      speechPipeline = createLiveAgentSpeechPipeline(setup.pipeline, {
        diagnostics: sttDiagnostics,
        vad: ctx.proc.userData.vad as silero.VAD,
        // The session environment check above has already refused the job if
        // the key is missing.
        credentials: { deepSeekApiKey: process.env[DEEPSEEK_API_KEY_VARIABLE]! },
      });
    } catch (error) {
      await failLiveAgentAttempt(
        LIVE_AGENT_FAILURE_STAGE.STARTUP,
        LIVE_AGENT_FAILURE_CODE.STARTUP_FAILED,
        error,
      );
      return;
    }
    const session = new voice.AgentSession(speechPipeline.sessionOptions);

    session.on(voice.AgentSessionEventTypes.UserInputTranscribed, ({ isFinal, transcript }) => {
      if (isFinal && transcript.trim()) sttDiagnostics.finalTranscript();
    });
    session.on(voice.AgentSessionEventTypes.UserTranscriptionTimeout, ({ speechDuration }) => {
      sttDiagnostics.transcriptionTimeout(speechDuration);
    });

    const persistedItemIds = new Set<string>();
    let authoredOpeningRequested = false;

    // LiveKit's speech handle joins the SDK stages without comparing clocks.
    session.on(voice.AgentSessionEventTypes.SpeechCreated, ({ speechHandle }) => {
      void ctx.room.localParticipant
        ?.setAttributes({
          [LIVE_AGENT_SPEECH_ATTRIBUTE]: speechHandle.id,
        })
        .catch(() => {});
    });
    session.on(voice.AgentSessionEventTypes.MetricsCollected, ({ metrics }) => {
      sessionMetrics.record(metrics);
      if (
        metrics.type !== 'llm_metrics' &&
        metrics.type !== 'tts_metrics' &&
        metrics.type !== 'eou_metrics'
      )
        return;
      const timing =
        metrics.type === 'llm_metrics'
          ? {
              firstTokenMs: metrics.ttftMs,
              durationMs: metrics.durationMs,
              cancelled: metrics.cancelled,
            }
          : metrics.type === 'tts_metrics'
            ? {
                firstByteMs: metrics.ttfbMs,
                durationMs: metrics.durationMs,
                cancelled: metrics.cancelled,
              }
            : {
                transcriptionMs: metrics.transcriptionDelayMs,
                endOfTurnMs: metrics.endOfUtteranceDelayMs,
              };
      console.info(
        JSON.stringify({
          event: 'live_agent',
          stage: metrics.type,
          liveSessionId: context.liveSessionId,
          turnId: metrics.speechId,
          ...timing,
        }),
      );
    });

    // Whether the Stakeholder had begun speaking the reply in progress.
    session.on(voice.AgentSessionEventTypes.AgentStateChanged, (event) => {
      if (event.newState === 'thinking') replyOutputStarted = false;
      if (event.newState === 'speaking') replyOutputStarted = true;
      transcriptTurnOrder.recordStakeholderSpeakingState(event.newState === 'speaking');
    });

    session.on(voice.AgentSessionEventTypes.Error, (event) => {
      const providerError = 'error' in event.error ? event.error.error : event.error;
      const failure = classifyLiveAgentPipelineFailure(providerError);
      const stage = resolveLiveAgentFailureStage(event.error);
      // The SDK retries recoverable errors itself; they are counted, not acted on.
      if (event.error.recoverable) {
        sessionMetrics.recordRecoverableProviderError({ stage, code: failure.code });
        return;
      }
      void failLiveAgentAttempt(stage, failure.code, providerError);
    });

    session.on(voice.AgentSessionEventTypes.ConversationItemAdded, (event) => {
      const item = event.item;
      if (item.type !== 'message') return;
      // Only the two sides of the conversation are transcript turns. This one
      // event covers all of them: the Student's final ASR transcript, the
      // Stakeholder's generated reply, a reply cut short by a barge-in — which
      // is recorded as far as it was actually spoken — and the opening line,
      // which `say()` reports here too.
      if (item.role !== 'user' && item.role !== 'assistant') return;
      if (persistedItemIds.has(item.id)) return;
      persistedItemIds.add(item.id);

      const content = item.textContent?.trim();
      if (!content) return;
      const role =
        item.role === 'user' ? REHEARSAL_MESSAGE_ROLE.STUDENT : REHEARSAL_MESSAGE_ROLE.STAKEHOLDER;
      // Only typed Student turns carry the browser's client id.
      const clientMessageId =
        item.role === 'user' ? readLiveAgentTypedMessageClientId(item) : undefined;

      const isAuthoredOpening =
        authoredOpeningRequested &&
        role === REHEARSAL_MESSAGE_ROLE.STAKEHOLDER &&
        context.stakeholder.firstMessage.trim().startsWith(content);
      if (isAuthoredOpening) authoredOpeningRequested = false;
      const transcriptCommand = buildLiveAgentTranscriptCommand(
        { id: item.id, role, content, ...(clientMessageId ? { clientMessageId } : {}) },
        isAuthoredOpening,
      );
      transcriptTurnOrder.recordConversationTurn({
        createdAt: item.createdAt,
        transcriptCommand,
        clientMessageId,
      });
    });

    // A turn spoken just before the worker goes down still belongs in the
    // transcript, so shutdown waits for the writes already queued, up to the
    // drain bound.
    ctx.addShutdownCallback(async () => {
      await drainTranscriptWrites();
      // This summary includes cancelled requests and unsettled writes.
      console.log(
        JSON.stringify({
          msg: 'live agent session metrics',
          rehearsalId: context.rehearsalId,
          liveSessionId: context.liveSessionId,
          profileId: setup.profileId,
          profileVersion: setup.profileVersion,
          failure: attemptFailure ?? null,
          ...sessionMetrics.summarize(),
          sttTransport: sttDiagnostics.stop(),
        }),
      );
    });

    /**
     * Start-up is timed separately from the turn metrics because it is not a
     * turn: it is the wait the Student sees between pressing Start and the
     * Stakeholder's first word, and the two halves fail for different reasons.
     * `connect` is LiveKit; `start` is the speech pipeline coming up.
     */
    // Registered before the Agent publishes audio: the browser reports playing
    // each subscribed Agent track once.
    const studentPlayback = listenForLiveAgentStudentPlayback(
      ctx.room,
      jobMetadata.participantIdentity,
    );
    const connectStartedAt = performance.now();
    let connectedAt: number;

    try {
      await ctx.connect();
      connectedAt = performance.now();
      await session.start({
        agent: createLiveAgent(context, speechPipeline.llm),
        room: ctx.room,
        inputOptions: {
          participantIdentity: jobMetadata.participantIdentity,
          closeOnDisconnect: false,
          textInputCallback: answerLiveAgentTypedInput,
        },
        outputOptions: LIVE_AGENT_ROOM_OUTPUT_OPTIONS,
      });
    } catch (error) {
      await failLiveAgentAttempt(
        LIVE_AGENT_FAILURE_STAGE.STARTUP,
        LIVE_AGENT_FAILURE_CODE.STARTUP_FAILED,
        error,
      );
      return;
    }
    const startedAt = performance.now();
    console.log(
      JSON.stringify({
        msg: 'live agent session startup',
        rehearsalId: context.rehearsalId,
        liveSessionId: context.liveSessionId,
        roomConnectMs: connectedAt - connectStartedAt,
        pipelineStartMs: startedAt - connectedAt,
      }),
    );

    // The Instructor's opening line, spoken verbatim rather than generated, and
    // only when the transcript is empty — a reconnecting Agent resumes the
    // conversation it already started instead of greeting the Student twice.
    if (!context.openingRecorded && context.transcript.length === 0) {
      const greetingRequestedAt = Date.now();
      let studentJoinedAt = greetingRequestedAt;
      let greetingSpokenAt = greetingRequestedAt;
      const greeting = await speakLiveAgentGreetingOnceStudentCanHear({
        waitForStudentParticipant: async () => {
          await ctx.waitForParticipant(jobMetadata.participantIdentity);
          studentJoinedAt = Date.now();
        },
        waitForStudentPlayback: () => studentPlayback,
        playbackWaitMs: LIVE_AGENT_GREETING_PLAYBACK_WAIT_MS,
        speakGreeting: () => {
          greetingSpokenAt = Date.now();
          authoredOpeningRequested = true;
          session.say(context.stakeholder.firstMessage);
        },
      });
      if (greeting.spoken) {
        console.log(
          JSON.stringify({
            msg: 'live agent greeting dispatched',
            rehearsalId: context.rehearsalId,
            liveSessionId: context.liveSessionId,
            studentJoinWaitMs: studentJoinedAt - greetingRequestedAt,
            studentPlaybackWaitMs: greetingSpokenAt - studentJoinedAt,
            studentPlaybackConfirmed: greeting.studentPlaybackConfirmed,
          }),
        );
      }
    }
  },
});

cli.runApp(
  new ServerOptions({
    agent: fileURLToPath(import.meta.url),
    agentName: LIVE_AGENT_NAME,
    drainTimeout: 15_000,
  }),
);
