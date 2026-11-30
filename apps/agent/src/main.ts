import { buildLiveAgentTranscriptCommand } from './live-agent-transcript.ts';
import { createLiveAgentTranscriptTurnOrder } from './live-agent-transcript-order.ts';
import type { LiveAgentTranscriptAppendCommand } from '@rehearsal/shared/contracts/live-agent';
import { ServerOptions, cli, defineAgent, voice } from '@livekit/agents';
import {
  LIVE_AGENT_FAILURE_ATTRIBUTE,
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
import { speakLiveAgentGreetingOnceStudentJoins } from './live-agent-greeting.ts';
import {
  answerLiveAgentTypedInput,
  readLiveAgentTypedMessageClientId,
} from './live-agent-typed-input.ts';
import { readLiveAgentRuntimePackages } from './live-agent-runtime.ts';
import { LIVE_AGENT_ROOM_OUTPUT_OPTIONS } from './live-agent-session-options.ts';
import { createLiveAgentSpeechPipeline } from './live-agent-speech-pipeline.ts';
import { createSessionMetrics } from './session-metrics.ts';
import { installUncaughtExceptionGuard } from './tts-queue-race.ts';

// No env file is read here. The `dev` and `start` scripts wrap this process in
// `dotenvx run`, which layers .env.local over .env over the repository root
// .env — first file wins — and decrypts the credentials in the root one on the
// way through. In the image there are no env files at all: compose injects the
// variables directly, and the Dockerfile runs this entrypoint unwrapped.
//
// Doing it that way rather than in code keeps one loader per plane and makes
// the layering visible in package.json, where the API's is too.
assertLiveAgentStartupEnvironment();
installUncaughtExceptionGuard();

/**
 * The Agent worker registers under this name, so LiveKit dispatches it only
 * where the API explicitly asked for it. An unnamed worker is dispatched to
 * every room in the project automatically, which would put an Agent in rooms
 * that were never admitted through the Rehearsal lifecycle.
 */
const LIVE_AGENT_NAME = 'tcc-agent';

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
     * ends the attempt. Provider details stay in this log under the
     * correlation id. The Agent never switches provider, model, or mode.
     */
    let attemptFailed = false;
    let interactionClosed = false;
    let replyOutputStarted = false;
    let transcriptWrites: Promise<void> = Promise.resolve();
    // Created here so the failure path can release held turns; the writer it
    // calls is defined once the session context is known.
    const transcriptTurnOrder = createLiveAgentTranscriptTurnOrder<LiveAgentTranscriptTurn>(
      (turn) => persistTranscriptTurn(turn),
    );

    const closeConversation = (reason: string) => {
      if (interactionClosed) return;
      interactionClosed = true;
      console.log(`rehearsal ${jobMetadata.rehearsalId}: ${reason}, ending the session`);
      ctx.shutdown(reason);
    };

    const failLiveAgentAttempt = async (
      stage: LiveAgentFailureStage,
      code: LiveAgentPipelineFailureCode,
      error: unknown,
    ) => {
      if (attemptFailed) return;
      attemptFailed = true;
      const correlationId = randomUUID();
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
        error,
      );
      try {
        if (!ctx.room.isConnected) await ctx.connect();
        await ctx.room.localParticipant?.setAttributes({
          [LIVE_AGENT_FAILURE_ATTRIBUTE]: serializeLiveAgentFailure({ code, stage }),
        });
      } catch (attributeError) {
        console.error(
          `live agent failure ${correlationId}: could not tell the browser`,
          attributeError,
        );
      }
      // Turns already spoken are stored before the attempt's token is revoked.
      transcriptTurnOrder.releaseHeldConversationTurns();
      await transcriptWrites;
      try {
        await reportLiveAgentFailure(liveAgentSessionToken, {
          stage,
          code,
          outputStarted: replyOutputStarted,
          correlationId,
        });
      } catch (reportError) {
        console.error(`live agent failure ${correlationId}: could not record it`, reportError);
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
    } catch (error) {
      console.error(
        `rehearsal ${jobMetadata.rehearsalId}: could not read the live agent session`,
        error,
      );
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
    }).catch((error: unknown) => {
      console.error(`rehearsal ${context.rehearsalId}: could not record the Agent runtime`, error);
    });

    let speechPipeline;
    try {
      speechPipeline = createLiveAgentSpeechPipeline(setup.pipeline, {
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

    /**
     * Turns are persisted one at a time through `transcriptWrites`, in the
     * order the conversation produced them. The API assigns each stored
     * message the next sequence number, so two writes in flight at once would
     * be free to land out of order and the transcript would no longer read as
     * the conversation.
     */
    const persistedItemIds = new Set<string>();
    let authoredOpeningRequested = false;
    let transcriptPersistenceFailed = false;

    /**
     * Where each turn's latency went. `record` only folds numbers into
     * counters, which is deliberate: this handler runs on the session's own
     * task, once per stage per turn, so any work here is charged straight to
     * the Student's turn latency. Nothing is written to the API and no timer
     * is started — the totals are read once, below, when the session is
     * already closing.
     */
    const sessionMetrics = createSessionMetrics();
    session.on(voice.AgentSessionEventTypes.MetricsCollected, (event) => {
      sessionMetrics.record(event.metrics);
    });

    // Whether the Stakeholder had begun speaking the reply in progress.
    session.on(voice.AgentSessionEventTypes.AgentStateChanged, (event) => {
      if (event.newState === 'thinking') replyOutputStarted = false;
      if (event.newState === 'speaking') replyOutputStarted = true;
      transcriptTurnOrder.recordStakeholderSpeakingState(event.newState === 'speaking');
    });

    session.on(voice.AgentSessionEventTypes.Error, (event) => {
      if (event.error.recoverable) return;
      const providerError = 'error' in event.error ? event.error.error : event.error;
      const failure = classifyLiveAgentPipelineFailure(providerError);
      void failLiveAgentAttempt(
        resolveLiveAgentFailureStage(event.error),
        failure.code,
        providerError,
      );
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

    const persistTranscriptTurn = ({
      transcriptCommand,
      clientMessageId,
    }: LiveAgentTranscriptTurn) => {
      transcriptWrites = transcriptWrites.then(async () => {
        // After one turn is lost, later ones would leave a transcript with a
        // hole that reads as the conversation; the attempt is ending instead.
        if (transcriptPersistenceFailed) return;
        try {
          const result = await appendLiveAgentTranscriptMessage(
            liveAgentSessionToken,
            transcriptCommand,
          );
          // The API's answer is the proof the typed turn is stored Evidence;
          // the Student's browser shows it as saved only on this signal or on
          // a snapshot that contains the id. A lost signal leaves it unconfirmed.
          if (clientMessageId) {
            void ctx.room.localParticipant
              ?.sendText(clientMessageId, {
                topic: REHEARSAL_TYPED_MESSAGE_PERSISTED_TOPIC,
                destinationIdentities: [jobMetadata.participantIdentity],
              })
              .catch((error: unknown) => {
                console.error(
                  `rehearsal ${context.rehearsalId}: could not acknowledge a stored typed message`,
                  error,
                );
              });
          }
          // The response is how the Agent learns that Stop happened, or that
          // the conversation timer ran out, while it was mid-turn.
          if (!result.interactionOpen) closeConversation(`rehearsal is ${result.lifecycleState}`);
        } catch (error) {
          if (isLiveAgentSessionRevoked(error)) {
            closeConversation('live agent session was revoked');
            return;
          }
          // Evidence would be lost silently if the conversation went on, so
          // the loss ends the attempt as an explicit failure. Not awaited:
          // the failure path waits for this very write chain.
          transcriptPersistenceFailed = true;
          void failLiveAgentAttempt(
            LIVE_AGENT_FAILURE_STAGE.TRANSCRIPT_PERSISTENCE,
            LIVE_AGENT_FAILURE_CODE.TRANSCRIPT_PERSISTENCE_FAILED,
            error,
          );
        }
      });
    };

    // A turn spoken just before the worker goes down still belongs in the
    // transcript, so shutdown waits for the writes already queued.
    ctx.addShutdownCallback(async () => {
      // One line per Rehearsal rather than one per turn: enough to tell a slow
      // provider from a slow turn without the log becoming the hot path.
      console.log(
        JSON.stringify({
          msg: 'live agent session metrics',
          rehearsalId: context.rehearsalId,
          liveSessionId: context.liveSessionId,
          profileId: setup.profileId,
          profileVersion: setup.profileVersion,
          ...sessionMetrics.summarize(),
        }),
      );
      transcriptTurnOrder.releaseHeldConversationTurns();
      await transcriptWrites;
    });

    /**
     * Start-up is timed separately from the turn metrics because it is not a
     * turn: it is the wait the Student sees between pressing Start and the
     * Stakeholder's first word, and the two halves fail for different reasons.
     * `connect` is LiveKit; `start` is the speech pipeline coming up.
     */
    const connectStartedAt = Date.now();
    await ctx.connect();
    const connectedAt = Date.now();

    try {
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
    const startedAt = Date.now();
    console.log(
      JSON.stringify({
        msg: 'live agent session startup',
        rehearsalId: context.rehearsalId,
        roomConnectMs: connectedAt - connectStartedAt,
        pipelineStartMs: startedAt - connectedAt,
      }),
    );

    // The Instructor's opening line, spoken verbatim rather than generated, and
    // only when the transcript is empty — a reconnecting Agent resumes the
    // conversation it already started instead of greeting the Student twice.
    if (!context.openingRecorded && context.transcript.length === 0) {
      const greetingRequestedAt = Date.now();
      let greetingSpokenAt = greetingRequestedAt;
      const greetingSpoken = await speakLiveAgentGreetingOnceStudentJoins({
        waitForStudentParticipant: () => ctx.waitForParticipant(jobMetadata.participantIdentity),
        speakGreeting: () => {
          greetingSpokenAt = Date.now();
          authoredOpeningRequested = true;
          session.say(context.stakeholder.firstMessage);
        },
      });
      if (greetingSpoken) {
        console.log(
          JSON.stringify({
            msg: 'live agent greeting dispatched',
            rehearsalId: context.rehearsalId,
            studentJoinWaitMs: greetingSpokenAt - greetingRequestedAt,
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
  }),
);
