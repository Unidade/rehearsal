import { APIStatusError } from '@livekit/agents';
import { LIVE_AGENT_FAILURE_CODE, LIVE_AGENT_FAILURE_STAGE } from '@rehearsal/shared';
import { describe, expect, it } from 'vitest';
import { classifyLiveAgentPipelineFailure, resolveLiveAgentFailureStage } from './live-agent-failure.ts';

describe('classifyLiveAgentPipelineFailure', () => {
  it('maps provider payment failures to exhausted credits', () => {
    const error = new APIStatusError({
      message: 'insufficient balance',
      options: { statusCode: 402 },
    });
    expect(classifyLiveAgentPipelineFailure(error)).toEqual({
      code: LIVE_AGENT_FAILURE_CODE.PROVIDER_CREDITS_EXHAUSTED,
    });
  });

  it('maps quota-exhausted 429 responses to exhausted credits', () => {
    const error = new APIStatusError({
      message: 'RESOURCE_EXHAUSTED: quota exceeded',
      options: { statusCode: 429 },
    });
    expect(classifyLiveAgentPipelineFailure(error)).toEqual({
      code: LIVE_AGENT_FAILURE_CODE.PROVIDER_CREDITS_EXHAUSTED,
    });
  });

  it('reads the status out of a websocket handshake failure', () => {
    // What Fish Audio's TTS plugin actually throws when the account has no
    // API credit: a connection error, not an APIStatusError.
    const error = new Error(
      'Fish Audio websocket failed: Unexpected server response: 402',
    );
    expect(classifyLiveAgentPipelineFailure(error)).toEqual({
      code: LIVE_AGENT_FAILURE_CODE.PROVIDER_CREDITS_EXHAUSTED,
    });
  });

  it('maps a rejected handshake credential to an invalid configuration', () => {
    const error = new Error('WebSocket connection rejected with status 401');
    expect(classifyLiveAgentPipelineFailure(error)).toEqual({
      code: LIVE_AGENT_FAILURE_CODE.PROVIDER_CONFIGURATION_INVALID,
    });
  });

  it('ignores numbers in a message that are not a status', () => {
    const error = new Error('stream closed after 402 frames');
    expect(classifyLiveAgentPipelineFailure(error)).toEqual({
      code: LIVE_AGENT_FAILURE_CODE.PROVIDER_UNAVAILABLE,
    });
  });

  it('keeps ordinary provider outages distinct from account exhaustion', () => {
    const error = new APIStatusError({
      message: 'upstream unavailable',
      options: { statusCode: 503 },
    });
    expect(classifyLiveAgentPipelineFailure(error)).toEqual({
      code: LIVE_AGENT_FAILURE_CODE.PROVIDER_UNAVAILABLE,
    });
  });
});

describe('resolveLiveAgentFailureStage', () => {
  it.each([
    ['stt_error', LIVE_AGENT_FAILURE_STAGE.SPEECH_TO_TEXT],
    ['llm_error', LIVE_AGENT_FAILURE_STAGE.LANGUAGE_MODEL],
    ['tts_error', LIVE_AGENT_FAILURE_STAGE.TEXT_TO_SPEECH],
    ['interruption_detection_error', LIVE_AGENT_FAILURE_STAGE.INTERRUPTION_DETECTION],
  ] as const)('attributes %s to its pipeline stage', (type, stage) => {
    const error = { type } as Parameters<typeof resolveLiveAgentFailureStage>[0];
    expect(resolveLiveAgentFailureStage(error)).toBe(stage);
  });
});
