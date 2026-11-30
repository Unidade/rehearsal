import {
  FEEDBACK_SOURCE,
  type ActivityResponseFeedback,
  type RehearsalReadOnlyReason,
} from '@rehearsal/shared'

/**
 * Automatic feedback grades a single-choice answer the instant it is saved.
 * While Responses are still editable, showing it would let a Student switch
 * options until one reads "correct", leaking the answer key. The Student
 * therefore sees it only when the Room enables it and the Rehearsal has become
 * read-only (finalized, expired, or archived). Instructor feedback arrives
 * after the practice and is always visible. Evidence review always sees the
 * stored feedback.
 */
export function isRehearsalAutomaticFeedbackVisibleToStudent(input: {
  roomAutomaticFeedbackVisible: boolean | null | undefined
  readOnlyReason: RehearsalReadOnlyReason
}) {
  return (
    input.roomAutomaticFeedbackVisible === true && input.readOnlyReason !== null
  )
}

/** Drops automatic feedback the Student may not see yet; never touches Instructor feedback. */
export function presentRehearsalActivityResponseForStudent<
  T extends { feedback: ActivityResponseFeedback | null },
>(activityResponse: T, automaticFeedbackVisible: boolean): T {
  if (
    automaticFeedbackVisible ||
    activityResponse.feedback?.source !== FEEDBACK_SOURCE.AUTO
  )
    return activityResponse
  return { ...activityResponse, feedback: null }
}
