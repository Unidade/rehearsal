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
 * Students see feedback once the Rehearsal becomes read-only. Automatic
 * grading also requires the Room to show it. Instructors can review Evidence
 * independently of Student visibility.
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
