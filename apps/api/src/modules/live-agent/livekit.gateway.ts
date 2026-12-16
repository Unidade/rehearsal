import { ParticipantInfo_Kind, TrackSource } from '@livekit/protocol'
import { AccessToken, AgentDispatchClient, RoomServiceClient, ServerError } from 'livekit-server-sdk'
import {
  LIVE_AGENT_DISPATCH_RESULT,
  LIVEKIT_CALL_OPERATION,
  LIVEKIT_CALL_OUTCOME,
  OPERATIONAL_COUNTER_METRIC,
  OPERATIONAL_DURATION_METRIC,
  operationalMetrics,
  type LiveKitCallOperation,
  type LiveKitCallOutcome,
} from '../../shared/observability/operational-metrics.js'

/** The Agent worker registers under this name; dispatch is explicit, never automatic. */
export const LIVE_AGENT_NAME = 'tcc-agent'

/** Rehearsal conversations are short and the room is deleted on Stop. */
const LIVE_AGENT_ROOM_EMPTY_TIMEOUT_SECONDS = 120
const LIVE_AGENT_ROOM_DEPARTURE_TIMEOUT_SECONDS = 120

export interface LiveAgentRoomOpenCommand {
  liveSessionId: string
  liveKitRoomName: string
  rehearsalId: string
  participantIdentity: string
  liveAgentSessionToken: string
}

export interface LiveAgentStudentTokenCommand {
  liveKitRoomName: string
  participantIdentity: string
  expiresInSeconds: number
}

/** Whether the room still exists and whether a dispatched Agent is in it. */
export interface LiveAgentRoomPresence {
  roomExists: boolean
  agentPresent: boolean
}

/** The complete seam between Rehearsal's Live Agent domain and a room provider. */
export interface LiveAgentRoomGateway {
  getPublicUrl(): string
  inspectRoom(liveKitRoomName: string): Promise<LiveAgentRoomPresence>
  ensureRoomAndAgent(command: LiveAgentRoomOpenCommand): Promise<string>
  mintStudentToken(command: LiveAgentStudentTokenCommand): Promise<string>
  closeRoom(liveKitRoomName: string): Promise<void>
}

export interface LiveAgentRoomGatewayConfiguration {
  publicUrl?: string
  serverUrl?: string
  apiKey?: string
  apiSecret?: string
}

interface LiveAgentRoomGatewayLogger {
  info(bindings: { liveKitRoomName: string }, message: string): void
  error(bindings: { liveKitRoomName: string }, message: string): void
}

const REQUIRED_LIVE_AGENT_CONFIGURATION = [
  ['LIVEKIT_URL', 'publicUrl'],
  ['LIVEKIT_API_KEY', 'apiKey'],
  ['LIVEKIT_API_SECRET', 'apiSecret'],
] as const

export function findMissingLiveAgentConfiguration(
  configuration: LiveAgentRoomGatewayConfiguration,
): string[] {
  return REQUIRED_LIVE_AGENT_CONFIGURATION
    .filter(([, property]) => !configuration[property]?.trim())
    .map(([environmentName]) => environmentName)
}

function requireLiveAgentRoomGatewayConfiguration(
  configuration: LiveAgentRoomGatewayConfiguration,
): Required<Pick<LiveAgentRoomGatewayConfiguration, 'publicUrl' | 'apiKey' | 'apiSecret'>> &
Pick<LiveAgentRoomGatewayConfiguration, 'serverUrl'> {
  const publicUrl = configuration.publicUrl?.trim()
  const apiKey = configuration.apiKey?.trim()
  const apiSecret = configuration.apiSecret?.trim()
  if (!publicUrl || !apiKey || !apiSecret) {
    throw new Error('the live agent is not configured')
  }
  return { publicUrl, serverUrl: configuration.serverUrl?.trim(), apiKey, apiSecret }
}

/** The room service speaks HTTP(S) while participants connect over WS(S). */
function toLiveKitHttpHost(url: string) {
  return url.replace(/^ws/, 'http')
}

function recordLiveKitCall(
  operation: LiveKitCallOperation,
  outcome: LiveKitCallOutcome,
  startedAt: number,
) {
  operationalMetrics.recordDuration(
    OPERATIONAL_DURATION_METRIC.LIVEKIT_CALL,
    { operation, outcome },
    performance.now() - startedAt,
  )
}

/** Times one provider call; the failure is rethrown unchanged for the caller's classification. */
async function timeLiveKitCall<T>(
  operation: LiveKitCallOperation,
  call: () => Promise<T>,
): Promise<T> {
  const startedAt = performance.now()
  try {
    const result = await call()
    recordLiveKitCall(operation, LIVEKIT_CALL_OUTCOME.OK, startedAt)
    return result
  } catch (error) {
    recordLiveKitCall(operation, LIVEKIT_CALL_OUTCOME.ERROR, startedAt)
    throw error
  }
}

class LiveKitLiveAgentRoomGateway implements LiveAgentRoomGateway {
  readonly #configuration
  readonly #logger
  readonly #roomServiceClient
  readonly #agentDispatchClient

  constructor(
    configuration: LiveAgentRoomGatewayConfiguration,
    logger: LiveAgentRoomGatewayLogger,
  ) {
    this.#configuration = requireLiveAgentRoomGatewayConfiguration(configuration)
    this.#logger = logger
    const serverUrl = this.#configuration.serverUrl || this.#configuration.publicUrl
    this.#roomServiceClient = new RoomServiceClient(
      toLiveKitHttpHost(serverUrl),
      this.#configuration.apiKey,
      this.#configuration.apiSecret,
    )
    this.#agentDispatchClient = new AgentDispatchClient(
      toLiveKitHttpHost(serverUrl), this.#configuration.apiKey, this.#configuration.apiSecret,
    )
  }

  getPublicUrl() {
    return this.#configuration.publicUrl
  }

  async inspectRoom(liveKitRoomName: string): Promise<LiveAgentRoomPresence> {
    return timeLiveKitCall(LIVEKIT_CALL_OPERATION.INSPECT_ROOM, async () => {
      if ((await this.#roomServiceClient.listRooms([liveKitRoomName])).length === 0) {
        return { roomExists: false, agentPresent: false }
      }
      const participants = await this.#roomServiceClient.listParticipants(liveKitRoomName)
      return {
        roomExists: true,
        agentPresent: participants.some((participant) => participant.kind === ParticipantInfo_Kind.AGENT),
      }
    })
  }

  async ensureRoomAndAgent(command: LiveAgentRoomOpenCommand) {
    return timeLiveKitCall(LIVEKIT_CALL_OPERATION.ENSURE_ROOM_AND_AGENT, async () => {
      const existingRooms = await this.#roomServiceClient.listRooms([command.liveKitRoomName])
      if (existingRooms.length === 0) {
        await this.#roomServiceClient.createRoom({
          name: command.liveKitRoomName,
          emptyTimeout: LIVE_AGENT_ROOM_EMPTY_TIMEOUT_SECONDS,
          departureTimeout: LIVE_AGENT_ROOM_DEPARTURE_TIMEOUT_SECONDS,
          maxParticipants: 2,
          metadata: JSON.stringify({ liveSessionId: command.liveSessionId }),
        })
      }
      const existingDispatch = (await this.#agentDispatchClient.listDispatch(command.liveKitRoomName))
        .find((dispatch) => dispatch.agentName === LIVE_AGENT_NAME)
      if (existingDispatch) {
        operationalMetrics.incrementCounter(OPERATIONAL_COUNTER_METRIC.LIVE_AGENT_DISPATCH, {
          result: LIVE_AGENT_DISPATCH_RESULT.REUSED,
        })
        return existingDispatch.id
      }
      const dispatch = await this.#agentDispatchClient.createDispatch(command.liveKitRoomName, LIVE_AGENT_NAME, {
        metadata: JSON.stringify({
          liveSessionId: command.liveSessionId,
          rehearsalId: command.rehearsalId,
          participantIdentity: command.participantIdentity,
          liveAgentSessionToken: command.liveAgentSessionToken,
        }),
      })
      operationalMetrics.incrementCounter(OPERATIONAL_COUNTER_METRIC.LIVE_AGENT_DISPATCH, {
        result: LIVE_AGENT_DISPATCH_RESULT.CREATED,
      })
      return dispatch.id
    })
  }

  async mintStudentToken(command: LiveAgentStudentTokenCommand) {
    const accessToken = new AccessToken(this.#configuration.apiKey, this.#configuration.apiSecret, {
      identity: command.participantIdentity,
      ttl: command.expiresInSeconds,
    })
    accessToken.addGrant({
      room: command.liveKitRoomName,
      roomJoin: true,
      canPublish: true,
      canPublishSources: [TrackSource.MICROPHONE],
      canSubscribe: true,
      canPublishData: true,
      canUpdateOwnMetadata: false,
    })
    return accessToken.toJwt()
  }

  async closeRoom(liveKitRoomName: string) {
    const startedAt = performance.now()
    try {
      await this.#roomServiceClient.deleteRoom(liveKitRoomName)
      recordLiveKitCall(LIVEKIT_CALL_OPERATION.CLOSE_ROOM, LIVEKIT_CALL_OUTCOME.OK, startedAt)
    } catch (error) {
      if (error instanceof ServerError && (error.status === 404 || error.code === 'not_found')) {
        recordLiveKitCall(LIVEKIT_CALL_OPERATION.CLOSE_ROOM, LIVEKIT_CALL_OUTCOME.ALREADY_CLOSED, startedAt)
        this.#logger.info({ liveKitRoomName }, 'live agent room was already closed')
        return
      }
      recordLiveKitCall(LIVEKIT_CALL_OPERATION.CLOSE_ROOM, LIVEKIT_CALL_OUTCOME.ERROR, startedAt)
      this.#logger.error({ liveKitRoomName }, 'could not close the live agent room')
      throw error
    }
  }
}

class UnavailableLiveAgentRoomGateway implements LiveAgentRoomGateway {
  getPublicUrl(): string {
    throw new Error('the live agent is not configured')
  }

  async inspectRoom(): Promise<LiveAgentRoomPresence> {
    throw new Error('the live agent is not configured')
  }

  async ensureRoomAndAgent(): Promise<string> {
    throw new Error('the live agent is not configured')
  }

  async mintStudentToken(): Promise<string> {
    throw new Error('the live agent is not configured')
  }

  async closeRoom(): Promise<void> {
    // Closing an unavailable room provider is already complete.
  }
}

/** Creates one provider adapter per Fastify application instance. */
export function createLiveAgentRoomGateway(
  configuration: LiveAgentRoomGatewayConfiguration,
  logger: LiveAgentRoomGatewayLogger,
): LiveAgentRoomGateway {
  if (findMissingLiveAgentConfiguration(configuration).length > 0) {
    return new UnavailableLiveAgentRoomGateway()
  }
  return new LiveKitLiveAgentRoomGateway(configuration, logger)
}
