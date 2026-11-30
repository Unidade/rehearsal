import {
  type APIConnectOptions,
  DEFAULT_API_CONNECT_OPTIONS,
  initializeLogger,
  tts,
  voice,
} from '@livekit/agents';
import * as fishaudio from '@livekit/agents-plugin-fishaudio';
import {
  AudioFrame,
  AudioStream,
  Room,
  RoomEvent,
  type Track,
  TrackKind,
  dispose,
} from '@livekit/rtc-node';
import { AccessToken } from 'livekit-server-sdk';
import { randomUUID } from 'node:crypto';
import { LIVE_AGENT_ROOM_OUTPUT_OPTIONS } from '../src/live-agent-session-options.ts';

const LIVEKIT_TRANSCRIPTION_TOPIC = 'lk.transcription';
const STANDALONE_GREETING =
  'Olá! Este é um teste isolado da saída de texto e áudio do agente Rehearsal.';
const SYNTHETIC_TTS_SAMPLE_RATE = 24_000;
const SYNTHETIC_TTS_FRAME_DURATION_MS = 20;
const SYNTHETIC_TTS_DURATION_MS = 1_000;

type StandaloneTtsProvider = 'fish' | 'synthetic';

initializeLogger({ pretty: false, level: 'info' });

function readRequiredEnvironment(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
}

function selectStandaloneTtsProvider(): StandaloneTtsProvider {
  const argument = process.argv.find((value) => value.startsWith('--provider='));
  const provider = argument?.slice('--provider='.length) ?? 'synthetic';
  if (provider !== 'fish' && provider !== 'synthetic') {
    throw new Error(`unsupported provider ${provider}; expected fish or synthetic`);
  }
  return provider;
}

async function createRoomJoinToken(options: {
  roomName: string;
  identity: string;
  participantKind?: 'agent';
}): Promise<string> {
  const token = new AccessToken(
    readRequiredEnvironment('LIVEKIT_API_KEY'),
    readRequiredEnvironment('LIVEKIT_API_SECRET'),
    { identity: options.identity, ttl: '5m' },
  );
  token.addGrant({
    roomJoin: true,
    room: options.roomName,
    canPublish: true,
    canPublishData: true,
    canSubscribe: true,
  });
  if (options.participantKind) token.kind = options.participantKind;
  return token.toJwt();
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(
      () => reject(new Error(`${label} timed out after ${timeoutMs}ms`)),
      timeoutMs,
    );
    promise.then(
      (value) => {
        clearTimeout(timeout);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timeout);
        reject(error);
      },
    );
  });
}

class StandaloneToneSynthesizeStream extends tts.SynthesizeStream {
  label = 'rehearsal.StandaloneToneSynthesizeStream';

  protected override async run(): Promise<void> {
    let receivedText = false;
    for await (const input of this.input) {
      if (typeof input === 'string' && input.length > 0) receivedText = true;
      if (input !== tts.SynthesizeStream.END_OF_STREAM && typeof input !== 'symbol') continue;
    }
    if (!receivedText || this.abortSignal.aborted) return;

    this.markStarted();
    const samplesPerFrame = Math.floor(
      (SYNTHETIC_TTS_SAMPLE_RATE * SYNTHETIC_TTS_FRAME_DURATION_MS) / 1_000,
    );
    const frameCount = Math.floor(SYNTHETIC_TTS_DURATION_MS / SYNTHETIC_TTS_FRAME_DURATION_MS);
    let sampleIndex = 0;
    for (let frameIndex = 0; frameIndex < frameCount; frameIndex += 1) {
      const frame = AudioFrame.create(SYNTHETIC_TTS_SAMPLE_RATE, 1, samplesPerFrame);
      for (let index = 0; index < samplesPerFrame; index += 1) {
        frame.data[index] = Math.round(
          4_000 * Math.sin((2 * Math.PI * 440 * sampleIndex) / SYNTHETIC_TTS_SAMPLE_RATE),
        );
        sampleIndex += 1;
      }
      this.queue.put({
        requestId: 'standalone-tone',
        segmentId: 'standalone-tone',
        frame,
        final: frameIndex === frameCount - 1,
      });
    }
    this.queue.put(tts.SynthesizeStream.END_OF_STREAM);
  }
}

class StandaloneToneTTS extends tts.TTS {
  label = 'rehearsal.StandaloneToneTTS';

  constructor() {
    super(SYNTHETIC_TTS_SAMPLE_RATE, 1, { streaming: true });
  }

  override synthesize(): tts.ChunkedStream {
    throw new Error('standalone tone TTS only supports streaming synthesis');
  }

  override stream(options?: { connOptions?: APIConnectOptions }): tts.SynthesizeStream {
    return new StandaloneToneSynthesizeStream(
      this,
      options?.connOptions ?? DEFAULT_API_CONNECT_OPTIONS,
    );
  }
}

function attachFirstAudioFrame(track: Track, resolve: (value: number) => void): void {
  if (track.kind !== TrackKind.KIND_AUDIO) return;
  const reader = new AudioStream(track).getReader();
  void reader.read().then(({ done, value }) => {
    if (!done && value) resolve(value.samplesPerChannel);
    void reader.cancel();
  });
}

const provider = selectStandaloneTtsProvider();
const roomName = `rehearsal-output-${randomUUID()}`;
const studentIdentity = `standalone-student-${randomUUID()}`;
const agentIdentity = `standalone-agent-${randomUUID()}`;
const livekitUrl = readRequiredEnvironment('LIVEKIT_URL');
const studentRoom = new Room();
const agentRoom = new Room();
let session: voice.AgentSession | undefined;
let selectedTts: tts.TTS | undefined;

const transcriptReceived = new Promise<string>((resolve) => {
  studentRoom.registerTextStreamHandler(
    LIVEKIT_TRANSCRIPTION_TOPIC,
    async (reader, participant) => {
      if (participant.identity !== agentIdentity) return;
      resolve(await reader.readAll());
    },
  );
});
const audioReceived = new Promise<number>((resolve) => {
  studentRoom.on(RoomEvent.TrackSubscribed, (track, _publication, participant) => {
    if (participant.identity === agentIdentity) attachFirstAudioFrame(track, resolve);
  });
});

try {
  const [studentToken, agentToken] = await Promise.all([
    createRoomJoinToken({ roomName, identity: studentIdentity }),
    createRoomJoinToken({ roomName, identity: agentIdentity, participantKind: 'agent' }),
  ]);
  await studentRoom.connect(livekitUrl, studentToken);
  await agentRoom.connect(livekitUrl, agentToken);

  selectedTts =
    provider === 'fish'
      ? new fishaudio.TTS({
          model: 's2.1-pro-free',
          voiceId: '7f9e39457c094a1888826499ec7daa29',
        })
      : new StandaloneToneTTS();
  session = new voice.AgentSession({
    vad: null,
    tts: selectedTts,
    turnHandling: { turnDetection: 'manual' },
  });
  await session.start({
    agent: new voice.Agent({ instructions: 'Standalone output verification.' }),
    room: agentRoom,
    inputOptions: { participantIdentity: studentIdentity, closeOnDisconnect: false },
    outputOptions: LIVE_AGENT_ROOM_OUTPUT_OPTIONS,
  });

  const startedAt = Date.now();
  const speech = session.say(STANDALONE_GREETING);
  const transcript = await withTimeout(transcriptReceived, 5_000, 'agent transcript');
  const transcriptMs = Date.now() - startedAt;
  const samplesPerChannel = await withTimeout(
    audioReceived,
    provider === 'fish' ? 15_000 : 10_000,
    'agent audio',
  );
  const audioFirstFrameMs = Date.now() - startedAt;
  await withTimeout(speech.waitForPlayout(), 20_000, 'agent playout');
  const playoutMs = Date.now() - startedAt;

  console.log(
    JSON.stringify({
      ok: transcript.includes(STANDALONE_GREETING),
      provider,
      roomName,
      transcriptMs,
      transcript,
      audioFirstFrameMs,
      playoutMs,
      samplesPerChannel,
    }),
  );
  if (!transcript.includes(STANDALONE_GREETING)) process.exitCode = 1;
} catch (error) {
  console.error(
    JSON.stringify({
      ok: false,
      provider,
      roomName,
      error: error instanceof Error ? error.message : String(error),
    }),
  );
  process.exitCode = 1;
} finally {
  await session?.close().catch(() => {});
  await selectedTts?.close().catch(() => {});
  await Promise.all([studentRoom.disconnect(), agentRoom.disconnect()]);
  await dispose();
}
