import {
  FEEDBACK_SOURCE,
  type ActivityResponseFeedback,
  type RehearsalReadOnlyReason,
} from '@rehearsal/shared'

/** Which stored feedback the Student may see on their own Rehearsal. */
export type RehearsalStudentFeedbackVisibility = {
  automatic: boolean
  instructor: boolean
}

/**
 * A Rehearsal is interview practice; answering Activities is the closing step.
 * Feedback therefore reaches the Student only once the Rehearsal is read-only
 * (finalized, expired, or archived). Before that, automatic feedback would let
 * a Student switch options until one reads "correct", and Instructor feedback
 * would pull attention away from the interview while a re-save could still
 * replace the reviewed answer. Automatic feedback additionally requires the
 * Room to show it. Evidence review always sees the stored feedback.
 */
export function resolveRehearsalStudentFeedbackVisibility(input: {
  roomAutomaticFeedbackVisible: boolean | null | undefined
  readOnlyReason: RehearsalReadOnlyReason
}): RehearsalStudentFeedbackVisibility {
  const readOnly = input.readOnlyReason !== null
  return {
    automatic: readOnly && input.roomAutomaticFeedbackVisible === true,
    instructor: readOnly,
  }
}

/** Drops the feedback on one Activity Response that the Student may not see yet. */
export function presentRehearsalActivityResponseForStudent<
  T extends { feedback: ActivityResponseFeedback | null },
>(activityResponse: T, visibility: RehearsalStudentFeedbackVisibility): T {
  const feedback = activityResponse.feedback
  if (!feedback) return activityResponse
  const visible =
    feedback.source === FEEDBACK_SOURCE.AUTO
      ? visibility.automatic
      : visibility.instructor
  return visible ? activityResponse : { ...activityResponse, feedback: null }
}
