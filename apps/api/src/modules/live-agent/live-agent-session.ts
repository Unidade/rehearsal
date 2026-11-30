import type { liveAgentSessions } from '../../db/domain.schema.js'

export interface LiveAgentSessionGrant {
  liveSessionId: string
  rehearsalId: string
  roomId: string
  studentId: string
  liveKitRoomName: string
}

/**
 * A Live Session record's lifecycle. `provisioning` is a claim whose owner is
 * creating the LiveKit room and dispatch; `active` may receive browser
 * attachments; `ending` is termination in progress; `ended` is final.
 */
export const LIVE_AGENT_SESSION_STATUS = {
  PROVISIONING: 'provisioning',
  ACTIVE: 'active',
  ENDING: 'ending',
  ENDED: 'ended',
} as const satisfies Record<
  string,
  typeof liveAgentSessions.$inferSelect.status
>

export type LiveAgentSessionStatus =
  (typeof LIVE_AGENT_SESSION_STATUS)[keyof typeof LIVE_AGENT_SESSION_STATUS]

export function buildLiveAgentStudentIdentity(studentId: string) {
  return `rehearsal-student:${studentId}`
}
