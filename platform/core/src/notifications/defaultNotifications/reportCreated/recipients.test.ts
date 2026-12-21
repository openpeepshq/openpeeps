import { describe, expect, it } from 'vitest';
import { moderatorsToNotify } from './recipients';

describe('moderatorsToNotify', () => {
  it('keeps every moderator id, deduplicated', () => {
    expect(moderatorsToNotify(['mod-a', 'mod-b', 'mod-a'])).toEqual([
      'mod-a',
      'mod-b',
    ]);
  });

  it('excludes the given profile', () => {
    expect(moderatorsToNotify(['mod-a', 'mod-b'], 'mod-a')).toEqual(['mod-b']);
  });

  it('excludes the reporter from their own report (no self-notification)', () => {
    expect(
      moderatorsToNotify(['reporter-1', 'mod-a', 'mod-b'], 'reporter-1'),
    ).toEqual(['mod-a', 'mod-b']);
  });

  it('drops empty ids', () => {
    expect(moderatorsToNotify(['', 'mod-a', undefined as never])).toEqual([
      'mod-a',
    ]);
  });

  it('returns nothing when the excluded profile is the only moderator', () => {
    expect(moderatorsToNotify(['mod-a'], 'mod-a')).toEqual([]);
  });

  it('excludes nobody when no id is given', () => {
    expect(moderatorsToNotify(['mod-a', 'mod-b'], undefined)).toEqual([
      'mod-a',
      'mod-b',
    ]);
  });
});
