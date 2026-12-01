import { describe, expect, it } from 'vitest';
import type { AuthorizationData, PublicPostInput, PublicPost } from '../types';
import { getPostRelationships } from './capabilitiesHelpers';
import {
  canManageEventRsvps,
  canEditPostOrEvent,
  canStartJam,
  isEventOrganizer,
} from './postHelpers';

const event = (coOrganizers?: string[], extra: Record<string, unknown> = {}) =>
  ({
    visibility: 'public',
    profile: { id: 'organizer' },
    data: { type: 'event', coOrganizers, ...extra },
  }) as unknown as PublicPostInput;

const auth = (profileId: string) =>
  ({ profile: { id: profileId } }) as unknown as AuthorizationData;

describe('getPostRelationships co-organizer (collaborator) derivation', () => {
  it('grants the collaborator relationship to a named co-organizer', () => {
    const relationships = getPostRelationships(
      auth('co'),
      event(['co', 'other']),
    );
    expect(relationships).toContain('collaborator');
  });

  it('does not grant collaborator to a profile outside the list', () => {
    const relationships = getPostRelationships(auth('stranger'), event(['co']));
    expect(relationships).not.toContain('collaborator');
  });

  it('does not grant collaborator when the list is empty or absent', () => {
    expect(getPostRelationships(auth('co'), event([]))).not.toContain(
      'collaborator',
    );
    expect(getPostRelationships(auth('co'), event(undefined))).not.toContain(
      'collaborator',
    );
  });

  it('does not grant collaborator on non-event posts', () => {
    const post = {
      visibility: 'public',
      profile: { id: 'organizer' },
      data: { type: 'post', body: 'hi' },
    } as unknown as PublicPostInput;
    expect(getPostRelationships(auth('co'), post)).not.toContain(
      'collaborator',
    );
  });
});

describe('canManageEventRsvps for co-organizers', () => {
  const base = (coOrganizers?: string[]) =>
    ({
      profile: { id: 'organizer' },
      data: { type: 'event', coOrganizers },
    }) as unknown as PublicPost;

  it('lets a co-organizer manage RSVPs', () => {
    expect(canManageEventRsvps({ id: 'co' }, base(['co']))).toBe(true);
  });

  it('still lets the primary organizer manage RSVPs', () => {
    expect(canManageEventRsvps({ id: 'organizer' }, base(['co']))).toBe(true);
  });

  it('keeps a stranger out', () => {
    expect(canManageEventRsvps({ id: 'stranger' }, base(['co']))).toBe(false);
  });
});

describe('canEditPostOrEvent (edit menu + start-jam gate, issue #383)', () => {
  const base = (coOrganizers?: string[]) =>
    ({
      profile: { id: 'organizer' },
      data: { type: 'event', coOrganizers },
    }) as unknown as PublicPost;

  it('lets the primary organizer edit', () => {
    expect(canEditPostOrEvent({ id: 'organizer' }, base(['co']))).toBe(true);
  });

  it('lets a co-organizer edit', () => {
    expect(canEditPostOrEvent({ id: 'co' }, base(['co']))).toBe(true);
  });

  it('keeps a stranger out', () => {
    expect(canEditPostOrEvent({ id: 'stranger' }, base(['co']))).toBe(false);
  });

  it('grants jam start (canManageEventRsvps) but not edit (canEditPostOrEvent) to a non-owner jam moderator', () => {
    // A moderator can start a live jam (canManageEventRsvps) but does not
    // edit the event, so the two predicates deliberately disagree here.
    const post = {
      profile: { id: 'organizer' },
      data: {
        type: 'event',
        coOrganizers: [],
        jam: { moderators: ['mod'] },
      },
    } as unknown as PublicPost;
    expect(canManageEventRsvps({ id: 'mod' }, post)).toBe(true);
    expect(canEditPostOrEvent({ id: 'mod' }, post)).toBe(false);
  });

  it('on non-event posts, matches the author only (the UI owner-check surface)', () => {
    const post = {
      profile: { id: 'organizer' },
      data: { type: 'post', body: 'hi' },
    } as unknown as PublicPost;
    // The predicate is broader than events on purpose: on non-event posts it
    // returns true for the author, matching the owner-only `isOwner` gate the
    // post UI uses. Non-event posts have no co-organizer list, so anyone else
    // is out.
    expect(canEditPostOrEvent({ id: 'organizer' }, post)).toBe(true); // author
    expect(canEditPostOrEvent({ id: 'co' }, post)).toBe(false); // no co-org on posts
  });

  it('handles a missing profile safely', () => {
    expect(canEditPostOrEvent(undefined, base(['co']))).toBe(false);
  });
});

describe('isEventOrganizer (issue #383)', () => {
  const base = (coOrganizers?: string[]) =>
    ({
      profile: { id: 'organizer' },
      data: { type: 'event', coOrganizers },
    }) as unknown as PublicPost;

  it('true for the primary organizer', () => {
    expect(isEventOrganizer({ id: 'organizer' }, base(['co']))).toBe(true);
  });

  it('true for a named co-organizer', () => {
    expect(isEventOrganizer({ id: 'co' }, base(['co']))).toBe(true);
  });

  it('false for a stranger', () => {
    expect(isEventOrganizer({ id: 'stranger' }, base(['co']))).toBe(false);
  });

  it('false for an organizer of a different (non-event) post', () => {
    const post = {
      profile: { id: 'organizer' },
      data: { type: 'post', body: 'hi' },
    } as unknown as PublicPost;
    expect(isEventOrganizer({ id: 'organizer' }, post)).toBe(false);
  });

  it('handles a missing profile safely', () => {
    expect(isEventOrganizer(undefined, base(['co']))).toBe(false);
  });
});

describe('canStartJam (issue #383)', () => {
  const event = (co?: string[], mods?: string[]) =>
    ({
      profile: { id: 'organizer' },
      data: {
        type: 'event',
        coOrganizers: co,
        jam: { moderators: mods },
      },
    }) as unknown as PublicPost;

  it('lets the primary organizer start (even when not a moderator)', () => {
    expect(canStartJam({ id: 'organizer' }, event(['co']))).toBe(true);
  });

  it('lets a co-organizer start (even when not a moderator)', () => {
    expect(canStartJam({ id: 'co' }, event(['co']))).toBe(true);
  });

  it('lets a jam moderator start (even without organizer rights)', () => {
    expect(canStartJam({ id: 'mod' }, event(undefined, ['mod']))).toBe(true);
  });

  it('keeps a stranger out', () => {
    expect(canStartJam({ id: 'stranger' }, event(['co'], ['mod']))).toBe(false);
  });
});
