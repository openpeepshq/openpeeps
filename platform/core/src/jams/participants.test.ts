import { describe, expect, it } from 'vitest';
import {
  EGRESS_IDENTITY_PREFIX,
  isEgressIdentity,
  isRecorderIdentity,
  RECORDER_IDENTITY_PREFIX,
  splitJamParticipants,
} from './livekit';

describe('splitJamParticipants', () => {
  it('returns zero observers and no humans for an empty room', () => {
    expect(splitJamParticipants([])).toEqual({ humans: [], observers: 0 });
  });

  it('counts a single hidden external session', () => {
    expect(splitJamParticipants(['EG_abc-123'])).toEqual({
      humans: [],
      observers: 1,
    });
  });

  it('counts many external sessions and keeps human identities', () => {
    expect(
      splitJamParticipants(['EG_a', 'user-1', 'EG_b', 'user-2', 'user-3']),
    ).toEqual({ humans: ['user-1', 'user-2', 'user-3'], observers: 2 });
  });

  it('returns zero observers when only humans are connected', () => {
    expect(splitJamParticipants(['user-1'])).toEqual({
      humans: ['user-1'],
      observers: 0,
    });
  });

  it('treats only the egress prefix as egress', () => {
    expect(isEgressIdentity(`${EGRESS_IDENTITY_PREFIX}x`)).toBe(true);
    expect(isEgressIdentity('eg_x')).toBe(false);
    expect(isEgressIdentity(`USER_${EGRESS_IDENTITY_PREFIX}x`)).toBe(false);
  });

  it('treats only the recorder prefix as recorder egress', () => {
    expect(isRecorderIdentity(`${RECORDER_IDENTITY_PREFIX}x`)).toBe(true);
    expect(isRecorderIdentity(`${RECORDER_IDENTITY_PREFIX}abc-123`)).toBe(true);
    expect(isRecorderIdentity('eg_x')).toBe(false);
    expect(isRecorderIdentity(`${EGRESS_IDENTITY_PREFIX}x`)).toBe(false);
    expect(isRecorderIdentity(`USER_${RECORDER_IDENTITY_PREFIX}x`)).toBe(false);
  });

  it('excludes recorder egress from humans and observers', () => {
    expect(splitJamParticipants(['abc-123', 'EGR_abc-123'])).toEqual({
      humans: ['abc-123'],
      observers: 0,
    });
  });

  it('counts observers and humans beside recorder egress', () => {
    expect(
      splitJamParticipants([
        'abc-123',
        'EC_abc-123',
        'EG_abc-123',
        'EGR_abc-123',
        'EGR_def-456',
      ]),
    ).toEqual({ humans: ['abc-123', 'EC_abc-123'], observers: 1 });
  });
});
