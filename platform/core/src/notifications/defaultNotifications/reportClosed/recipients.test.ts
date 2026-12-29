import { describe, expect, it } from 'vitest';
import { moderatorsToNotify } from '../reportCreated/recipients';

describe('moderatorsToNotify (reportClosed recipients)', () => {
  it('excludes the moderator who closed the report', () => {
    expect(
      moderatorsToNotify(['actor-1', 'mod-a', 'mod-b'], 'actor-1'),
    ).toEqual(['mod-a', 'mod-b']);
  });

  it('keeps the reporter in the audience', () => {
    expect(moderatorsToNotify(['reporter-1', 'mod-a'], 'actor-1')).toEqual([
      'reporter-1',
      'mod-a',
    ]);
  });

  it('returns nothing when the actor is the only moderator', () => {
    expect(moderatorsToNotify(['actor-1'], 'actor-1')).toEqual([]);
  });
});
