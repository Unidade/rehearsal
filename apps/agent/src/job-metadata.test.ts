import { describe, expect, it } from 'vitest';
import { parseLiveAgentJobMetadata } from './job-metadata.ts';

const liveAgentJobMetadataFixture = {
  liveSessionId: 'live-session-1',
  rehearsalId: 'rehearsal-1',
  participantIdentity: 'rehearsal-student:student-1',
  liveAgentSessionToken: 'token-1',
};

describe('parseLiveAgentJobMetadata', () => {
  it('reads the session dispatched by the API', () => {
    expect(parseLiveAgentJobMetadata(JSON.stringify(liveAgentJobMetadataFixture)))
      .toEqual(liveAgentJobMetadataFixture);
  });

  it('refuses a job with no dispatch metadata', () => {
    expect(parseLiveAgentJobMetadata(undefined)).toBeNull();
    expect(parseLiveAgentJobMetadata('')).toBeNull();
  });

  it('refuses malformed dispatch metadata', () => {
    expect(parseLiveAgentJobMetadata('not json')).toBeNull();
    expect(parseLiveAgentJobMetadata('null')).toBeNull();
  });

  it('refuses a dispatch missing any required field or carrying an empty session token', () => {
    for (const field of Object.keys(liveAgentJobMetadataFixture)) {
      const incompleteMetadata = { ...liveAgentJobMetadataFixture };
      Reflect.deleteProperty(incompleteMetadata, field);
      expect(parseLiveAgentJobMetadata(JSON.stringify(incompleteMetadata)), field).toBeNull();
    }
    expect(parseLiveAgentJobMetadata(JSON.stringify({
      ...liveAgentJobMetadataFixture,
      liveAgentSessionToken: '',
    }))).toBeNull();
  });
});
