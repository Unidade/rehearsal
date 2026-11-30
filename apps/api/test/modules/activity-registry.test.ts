import assert from 'node:assert/strict'
import { test } from 'vitest'
import { ACTIVITY_TYPE, ANSWER_TYPE, SUBMISSION_JUDGMENT } from '@rehearsal/shared'
import { activityHandler, ActivityAnswerInvalidError } from '../../src/modules/activities/activity-registry'
import { expectDomainResultError, expectDomainResultValue } from '../helpers/domain-result'

test('free text handler stays pending instructor review', () => {
  const handler = activityHandler(ACTIVITY_TYPE.FREE_TEXT)
  const configuration = handler.preparePersistence({ prompt: 'Summarize the interview' })
  const result = expectDomainResultValue(handler.resolve(configuration, { type: ANSWER_TYPE.FREE_TEXT, value: 'approved' }))

  assert.equal(result.resolution.feedback, null)
  assert.throws(() => handler.resolve(configuration, { type: ANSWER_TYPE.SINGLE_CHOICE, optionId: 'a' }))
})

test('single choice handler auto-grades against the authored correct option', () => {
  const handler = activityHandler(ACTIVITY_TYPE.SINGLE_CHOICE)
  const configuration = handler.preparePersistence({
    prompt: 'Choose one',
    options: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }],
    correctOptionId: 'b',
    feedback: { incorrect: 'Review the requirements.' },
  })

  const correct = expectDomainResultValue(handler.resolve(configuration, { type: ANSWER_TYPE.SINGLE_CHOICE, optionId: 'b' }))
  assert.deepEqual(correct.resolution.feedback, { judgment: SUBMISSION_JUDGMENT.CORRECT, source: 'auto' })

  const incorrect = expectDomainResultValue(handler.resolve(configuration, { type: ANSWER_TYPE.SINGLE_CHOICE, optionId: 'a' }))
  assert.deepEqual(incorrect.resolution.feedback, {
    judgment: SUBMISSION_JUDGMENT.INCORRECT,
    message: 'Review the requirements.',
    source: 'auto',
  })

  expectDomainResultError(
    handler.resolve(configuration, { type: ANSWER_TYPE.SINGLE_CHOICE, optionId: 'missing' }),
    ActivityAnswerInvalidError,
  )
  assert.throws(() => handler.preparePersistence({
    prompt: 'Invalid',
    options: [{ id: 'a', label: 'A' }, { id: 'a', label: 'Again' }],
    correctOptionId: 'a',
  }))
  assert.throws(() => handler.preparePersistence({
    prompt: 'Invalid',
    options: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }],
    correctOptionId: 'missing',
  }))
})
