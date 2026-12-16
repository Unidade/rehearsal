import { runDatabaseWriteTransaction } from '../../db/database.js'
import { createHash, randomUUID } from 'node:crypto'
import { and, desc, eq, gt, inArray, isNull, lte } from 'drizzle-orm'
import type { AppDatabase } from '../../db/database.js'
import {
  type LiveAgentFailureReportCommand,
  type LiveAgentSpeechPipelineSetup,
  LiveAgentSpeechPipelineSchema,
} from '@rehearsal/shared/contracts/live-agent'
import {
  liveAgentSessions,
  liveAgentSessionFailures,
  rehearsals,
  speechProfileVersions,
  roomExperienceConfigurations,
} from '../../db/domain.schema.js'
import {
  LIVE_AGENT_SESSION_STATUS,
  type LiveAgentSessionGrant,
  type LiveAgentSessionStatus,
} from './live-agent-session.js'
import { loadSynchronizedRehearsalLifecycleRecord } from '../rehearsals/rehearsal-lifecycle.repository.js'
import {
  authorizeRehearsalCapability,
  getRehearsalConversationEndUpperBound,
  REHEARSAL_CAPABILITY,
} from '../rehearsals/rehearsal-lifecycle.js'

/**
 * How long the Agent's session token outlives the latest possible end of the
 * conversation it serves, so turns spoken before the end are still written:
 * the Agent drains its transcript writes within seconds of the room closing.
 * Revocation on Finalize, expiry or archival remains the primary way a token
 * ends; this bound covers a delayed revocation, such as a stopped API.
 */
export const LIVE_AGENT_SESSION_TRANSCRIPT_FLUSH_GRACE_MS = 2 * 60_000

/**
 * How long a `provisioning` or `ending` record may go without progress before
 * another request or the reconciler treats its owner as dead. Room creation and
 * dispatch are two LiveKit HTTP calls, so this is far beyond a healthy owner.
 */
export const LIVE_AGENT_SESSION_ABANDONMENT_THRESHOLD_MS = 30_000

/**
 * How long an activated attempt may have no Agent in its room before it is
 * treated as dead. A dispatched Agent normally joins within a few seconds;
 * the browser gives up waiting for it after the same interval.
 */
export const LIVE_AGENT_SESSION_AGENT_JOIN_GRACE_MS = 20_000

/** SQLite reports a partial unique index by the columns it covers. */
const LIVE_AGENT_SESSION_ONE_CURRENT_CONSTRAINT_MESSAGE =
  'UNIQUE constraint failed: tentativas_voz.id_ensaio'

function hashLiveAgentSessionToken(token: string) {
  return createHash('sha256').update(token).digest('hex')
}

/** Only the one-current-session index; the generation and token constraints remain defects. */
function isLiveAgentSessionOneCurrentConstraintViolation(error: Error) {
  for (
    let candidate: unknown = error;
    candidate instanceof Error;
    candidate = candidate.cause
  ) {
    if (
      candidate.message
        .trimEnd()
        .endsWith(LIVE_AGENT_SESSION_ONE_CURRENT_CONSTRAINT_MESSAGE)
    )
      return true
  }
  return false
}

export type RehearsalLiveSessionRecord = typeof liveAgentSessions.$inferSelect

export type LiveAgentSessionClaim =
  | {
      claimed: true
      record: RehearsalLiveSessionRecord
      liveAgentSessionToken: string
    }
  | { claimed: false; current: RehearsalLiveSessionRecord | undefined }

export class LiveAgentSessionRepository {
  constructor(
    readonly database: AppDatabase,
    readonly currentTime: () => Date = () => new Date(),
    readonly generateToken: () => string = randomUUID,
    readonly generateId: () => string = randomUUID,
  ) {}

  findCurrent(rehearsalId: string) {
    return this.database
      .select()
      .from(liveAgentSessions)
      .where(
        and(
          eq(liveAgentSessions.rehearsalId, rehearsalId),
          isNull(liveAgentSessions.endedAt),
        ),
      )
      .get()
  }

  findExact(liveSessionId: string) {
    return this.database
      .select()
      .from(liveAgentSessions)
      .where(eq(liveAgentSessions.id, liveSessionId))
      .get()
  }

  /**
   * Claim the right to provision the Rehearsal's next Live Session, or report
   * the record that already holds it. The read and the insert share one write
   * transaction, and the partial unique index remains the authority across
   * processes: losing that race is a refused claim, not a failure. The
   * Room's published speech version supplies every attempt's setup.
   */
  async claimProvisioning(
    grant: Omit<LiveAgentSessionGrant, 'liveSessionId'>,
  ): Promise<LiveAgentSessionClaim> {
    const now = this.currentTime()
    const token = this.generateToken()
    try {
      return await runDatabaseWriteTransaction(
        this.database,
        async (transaction) => {
          const current = await transaction
            .select()
            .from(liveAgentSessions)
            .where(
              and(
                eq(liveAgentSessions.rehearsalId, grant.rehearsalId),
                isNull(liveAgentSessions.endedAt),
              ),
            )
            .get()
          if (current) return { claimed: false, current }
          const latest = await transaction
            .select({ generation: liveAgentSessions.generation })
            .from(liveAgentSessions)
            .where(eq(liveAgentSessions.rehearsalId, grant.rehearsalId))
            .orderBy(desc(liveAgentSessions.generation))
            .get()
          const lifecycle = await loadSynchronizedRehearsalLifecycleRecord(
            transaction,
            grant.rehearsalId,
            grant.studentId,
            now,
          )
          if (lifecycle.isErr()) throw lifecycle.error
          const recordState = lifecycle.value
          if (
            !recordState ||
            authorizeRehearsalCapability(
              recordState.roomLifecycleState,
              recordState.snapshot.state,
              REHEARSAL_CAPABILITY.STAKEHOLDER_CONVERSATION,
            ).isErr()
          )
            return { claimed: false, current: undefined }
          const experience = await transaction
            .select()
            .from(roomExperienceConfigurations)
            .where(eq(roomExperienceConfigurations.roomId, recordState.roomId))
            .get()
          if (!experience?.voiceEnabled)
            return { claimed: false, current: undefined }
          const conversationEndUpperBound =
            getRehearsalConversationEndUpperBound(recordState.snapshot)
          if (!conversationEndUpperBound)
            return { claimed: false, current: undefined }
          const record = await transaction
            .insert(liveAgentSessions)
            .values({
              id: this.generateId(),
              tokenHash: hashLiveAgentSessionToken(token),
              rehearsalId: grant.rehearsalId,
              liveKitRoomName: grant.liveKitRoomName,
              status: LIVE_AGENT_SESSION_STATUS.PROVISIONING,
              generation: (latest?.generation ?? 0) + 1,
              expiresAt: new Date(
                conversationEndUpperBound.getTime() +
                  LIVE_AGENT_SESSION_TRANSCRIPT_FLUSH_GRACE_MS,
              ),
              createdAt: now,
              updatedAt: now,
            })
            .returning()
            .get()
          return { claimed: true, record, liveAgentSessionToken: token }
        },
      )
    } catch (error) {
      if (
        !(error instanceof Error) ||
        !isLiveAgentSessionOneCurrentConstraintViolation(error)
      )
        throw error
      return {
        claimed: false,
        current: await this.findCurrent(grant.rehearsalId),
      }
    }
  }

  /** Activates only the exact claim still provisioning; an ended or revoked claim stays ended. */
  async markActive(liveSessionId: string, dispatchId: string) {
    return this.database
      .update(liveAgentSessions)
      .set({
        status: LIVE_AGENT_SESSION_STATUS.ACTIVE,
        liveKitAgentDispatchId: dispatchId,
        updatedAt: this.currentTime(),
      })
      .where(
        and(
          eq(liveAgentSessions.id, liveSessionId),
          eq(liveAgentSessions.status, LIVE_AGENT_SESSION_STATUS.PROVISIONING),
          isNull(liveAgentSessions.revokedAt),
          isNull(liveAgentSessions.endedAt),
        ),
      )
      .returning()
      .get()
  }

  async beginEndingCurrent(rehearsalId: string) {
    const now = this.currentTime()
    return this.database
      .update(liveAgentSessions)
      .set({
        status: LIVE_AGENT_SESSION_STATUS.ENDING,
        revokedAt: now,
        updatedAt: now,
      })
      .where(
        and(
          eq(liveAgentSessions.rehearsalId, rehearsalId),
          isNull(liveAgentSessions.endedAt),
        ),
      )
      .returning()
      .get()
  }

  /**
   * Revokes the exact record only while it is still in the status the caller
   * observed, so ending a dead `active` room or an abandoned claim can never
   * revoke a record that has since moved on.
   */
  async beginEndingExact(
    liveSessionId: string,
    observedStatus: LiveAgentSessionStatus,
  ) {
    const now = this.currentTime()
    return this.database
      .update(liveAgentSessions)
      .set({
        status: LIVE_AGENT_SESSION_STATUS.ENDING,
        revokedAt: now,
        updatedAt: now,
      })
      .where(
        and(
          eq(liveAgentSessions.id, liveSessionId),
          eq(liveAgentSessions.status, observedStatus),
          isNull(liveAgentSessions.endedAt),
        ),
      )
      .returning()
      .get()
  }

  async finishEnding(liveSessionId: string) {
    const now = this.currentTime()
    return this.database
      .update(liveAgentSessions)
      .set({
        status: LIVE_AGENT_SESSION_STATUS.ENDED,
        endedAt: now,
        updatedAt: now,
      })
      .where(
        and(
          eq(liveAgentSessions.id, liveSessionId),
          eq(liveAgentSessions.status, LIVE_AGENT_SESSION_STATUS.ENDING),
          isNull(liveAgentSessions.endedAt),
        ),
      )
      .returning()
      .get()
  }

  async findSetup(
    liveSessionId: string,
  ): Promise<LiveAgentSpeechPipelineSetup | undefined> {
    const row = await this.database
      .select({ version: speechProfileVersions })
      .from(liveAgentSessions)
      .innerJoin(rehearsals, eq(rehearsals.id, liveAgentSessions.rehearsalId))
      .innerJoin(
        roomExperienceConfigurations,
        eq(roomExperienceConfigurations.roomId, rehearsals.roomId),
      )
      .innerJoin(
        speechProfileVersions,
        eq(
          speechProfileVersions.id,
          roomExperienceConfigurations.speechProfileVersionId,
        ),
      )
      .where(eq(liveAgentSessions.id, liveSessionId))
      .get()
    return (
      row && {
        profileId: row.version.profileId,
        profileVersion: row.version.version,
        pipeline: LiveAgentSpeechPipelineSchema.parse(row.version.pipeline),
      }
    )
  }

  /** The first report wins: an attempt names the runtime that started it. */
  async recordAgentRuntime(
    liveSessionId: string,
    packages: Record<string, string>,
  ) {
    const updated = await this.database
      .update(liveAgentSessions)
      .set({ agentRuntime: packages })
      .where(
        and(
          eq(liveAgentSessions.id, liveSessionId),
          isNull(liveAgentSessions.agentRuntime),
        ),
      )
      .returning({ liveSessionId: liveAgentSessions.id })
      .get()
    return updated !== undefined
  }

  /** At most one terminal failure per attempt; a repeated report is ignored. */
  async recordFailure(
    liveSessionId: string,
    failure: LiveAgentFailureReportCommand,
  ) {
    const recorded = await this.database
      .insert(liveAgentSessionFailures)
      .values({
        liveSessionId,
        ...failure,
        occurredAt: this.currentTime(),
      })
      .onConflictDoNothing()
      .returning({ liveSessionId: liveAgentSessionFailures.liveSessionId })
      .get()
    return recorded !== undefined
  }

  /** A `provisioning` or `ending` record without progress belongs to a dead owner. */
  isAbandoned(record: RehearsalLiveSessionRecord) {
    return (
      record.updatedAt.getTime() <=
      this.currentTime().getTime() - LIVE_AGENT_SESSION_ABANDONMENT_THRESHOLD_MS
    )
  }

  /** An active attempt older than the join grace whose room has no Agent has lost it. */
  hasOutlivedAgentJoinGrace(record: RehearsalLiveSessionRecord) {
    return (
      record.updatedAt.getTime() <=
      this.currentTime().getTime() - LIVE_AGENT_SESSION_AGENT_JOIN_GRACE_MS
    )
  }

  listAbandoned() {
    return this.database
      .select()
      .from(liveAgentSessions)
      .where(
        and(
          inArray(liveAgentSessions.status, [
            LIVE_AGENT_SESSION_STATUS.PROVISIONING,
            LIVE_AGENT_SESSION_STATUS.ENDING,
          ]),
          isNull(liveAgentSessions.endedAt),
          lte(
            liveAgentSessions.updatedAt,
            new Date(
              this.currentTime().getTime() -
                LIVE_AGENT_SESSION_ABANDONMENT_THRESHOLD_MS,
            ),
          ),
        ),
      )
      .all()
  }

  /**
   * The dispatched Agent may resolve its token while its claim is still being
   * activated: the job can start before `markActive` commits. Ending revokes it.
   */
  async resolve(token: string): Promise<LiveAgentSessionGrant | null> {
    const resolved = await this.database
      .select({ session: liveAgentSessions, rehearsal: rehearsals })
      .from(liveAgentSessions)
      .innerJoin(rehearsals, eq(rehearsals.id, liveAgentSessions.rehearsalId))
      .where(
        and(
          eq(liveAgentSessions.tokenHash, hashLiveAgentSessionToken(token)),
          inArray(liveAgentSessions.status, [
            LIVE_AGENT_SESSION_STATUS.PROVISIONING,
            LIVE_AGENT_SESSION_STATUS.ACTIVE,
          ]),
          isNull(liveAgentSessions.revokedAt),
          gt(liveAgentSessions.expiresAt, this.currentTime()),
        ),
      )
      .get()
    if (!resolved) return null
    const capability = resolved.session
    return {
      liveSessionId: capability.id,
      rehearsalId: capability.rehearsalId,
      roomId: resolved.rehearsal.roomId,
      studentId: resolved.rehearsal.studentId,
      liveKitRoomName: capability.liveKitRoomName,
    }
  }
}
