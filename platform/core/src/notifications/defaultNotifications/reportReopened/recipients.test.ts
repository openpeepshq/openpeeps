import { describe, expect, it } from 'vitest';
import { moderatorsToNotify } from '../reportCreated/recipients';

describe('moderatorsToNotify (reportReopened recipients)', () => {
  it('excludes the moderator who acted so they are not notified of their own reopen', () => {
    expect(
      moderatorsToNotify(['actor-1', 'mod-a', 'mod-b'], 'actor-1'),
    ).toEqual(['mod-a', 'mod-b']);
  });

  it('keeps every other moderator on the capability filter', () => {
    expect(moderatorsToNotify(['mod-a', 'mod-b'], undefined)).toEqual([
      'mod-a',
      'mod-b',
    ]);
  });

  it('returns nothing when the actor is the only moderator', () => {
    expect(moderatorsToNotify(['actor-1'], 'actor-1')).toEqual([]);
  });
});
