import { describe, expect, it } from 'vitest';
import { coOrganizersRemovedToNotify } from './recipients';

describe('coOrganizersRemovedToNotify', () => {
  it('notifies co-organizers removed since the last save', () => {
    expect(
      coOrganizersRemovedToNotify(['co-a', 'co-b'], ['co-a'], 'organizer'),
    ).toEqual(['co-b']);
  });

  it('excludes the acting co-organizer when they step down (no self-notification)', () => {
    expect(
      coOrganizersRemovedToNotify(['co-a', 'co-b'], ['co-a'], 'co-b'),
    ).toEqual([]);
  });

  it('still notifies when the organizer removes a co-organizer', () => {
    // The actor is the organizer (not the removed co-organizer), so the
    // removed profile IS notified — only the acting profile is excluded.
    expect(coOrganizersRemovedToNotify(['co-a'], [], 'organizer')).toEqual([
      'co-a',
    ]);
  });

  it('returns nothing when the list is unchanged', () => {
    expect(
      coOrganizersRemovedToNotify(['co-a'], ['co-a'], 'organizer'),
    ).toEqual([]);
  });

  it('does not re-notify co-organizers who remain in the list', () => {
    expect(
      coOrganizersRemovedToNotify(
        ['co-a', 'co-b'],
        ['co-a', 'co-b'],
        'organizer',
      ),
    ).toEqual([]);
  });

  it('excludes the actor even when the actor is not in the previous list', () => {
    // Defensive: the actor id is a string filter, not an intersection with
    // `previous`.
    expect(coOrganizersRemovedToNotify(['co-a'], [], 'co-b')).toEqual(['co-a']);
  });
});
