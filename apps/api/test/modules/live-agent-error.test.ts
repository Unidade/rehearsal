import { LIVE_AGENT_FAILURE_CODE } from '@rehearsal/shared'
import { describe, expect, test } from 'vitest'
import { LiveAgentSessionUnavailableError } from '../../src/modules/live-agent/live-agent-error'
import { mapLiveAgentErrorToHttp } from '../../src/modules/live-agent/live-agent-error.http'

describe('Live Agent HTTP error seam', () => {
  test('maps room provisioning failures to one stable browser contract', () => {
    const mapped = mapLiveAgentErrorToHttp(
      new LiveAgentSessionUnavailableError({
        operation: 'open-session',
        cause: new Error('provider detail must stay server-side'),
      }),
    )

    expect(mapped).toEqual({
      statusCode: 503,
      code: LIVE_AGENT_FAILURE_CODE.SERVICE_UNAVAILABLE,
      message: 'the live agent is unavailable',
      details: {},
    })
  })

  test('maps room closure failures without exposing the provider error', () => {
    const mapped = mapLiveAgentErrorToHttp(
      new LiveAgentSessionUnavailableError({
        operation: 'close-session',
        cause: new Error('provider outage must stay server-side'),
      }),
    )

    expect(mapped).toEqual({
      statusCode: 503,
      code: LIVE_AGENT_FAILURE_CODE.SERVICE_UNAVAILABLE,
      message: 'the live agent is unavailable',
      details: {},
    })
  })
})
