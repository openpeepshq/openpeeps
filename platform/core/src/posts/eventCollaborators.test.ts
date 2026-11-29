import { beforeEach, describe, expect, it, vi } from 'vitest';

const { findProfile, getGroupRelationships } = vi.hoisted(() => ({
  findProfile: vi.fn(async (): Promise<unknown> => null),
  getGroupRelationships: vi.fn((): ['none'] => ['none']),
}));

// `checkCapabilities` is the real pure predicate; this stand-in keeps the
// role-level `core-posts-update` gate deterministic without loading the full
// capabilities config in a unit test.
vi.mock('@openpeepshq/common/lib', () => ({
  checkCapabilities: (
    caps: string[],
    roleCaps: { add?: string[] } = { add: [] },
  ) => ({ success: caps.every((c) => (roleCaps.add ?? []).includes(c)) }),
  getGroupRelationships,
}));

vi.mock('../profiles', () => ({ findProfile }));

import { canSeeEvent, validateEventCoOrganizers } from './eventCollaborators';

const profile = (id: string, type: 'local' | 'guest' | 'federated' = 'local') =>
  ({ id, type, memberships: [] }) as never;

const caller = (id: string, roles?: { capabilities: { add: string[] } }[]) =>
  ({ id, roles }) as never;

const publicPost = (
  audienceIds: readonly string[] = ['organizer'],
  jamModeratorIds: readonly string[] = [],
) =>
  ({
    id: 'p1',
    visibility: 'public' as const,
    audienceIds,
    jamModeratorIds,
  }) as never;
const groupPost = (
  audienceIds: readonly string[] = ['organizer'],
  jamModeratorIds: readonly string[] = [],
) =>
  ({
    id: 'p1',
    visibility: 'group' as const,
    group: { id: 'g1' },
    audienceIds,
    jamModeratorIds,
  }) as never;
const directPost = (
  audienceIds: readonly string[] = ['organizer'],
  jamModeratorIds: readonly string[] = [],
) =>
  ({
    id: 'p1',
    visibility: 'direct' as const,
    audienceIds,
    jamModeratorIds,
  }) as never;

const expectError = async (promise: Promise<unknown>, errorKey: string) => {
  await expect(promise).rejects.toMatchObject({ errorKey });
};
const expectNoResolves = () => expect(findProfile).not.toHaveBeenCalled();

describe('validateEventCoOrganizers', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getGroupRelationships.mockReturnValue(['none']);
  });

  it('returns the stored list untouched when the list is unchanged', async () => {
    const result = await validateEventCoOrganizers({
      caller: caller('organizer'),
      organizerId: 'organizer',
      post: publicPost(),
      previous: ['a', 'b'],
      next: ['b', 'a'],
    });
    expect(result).toEqual(['a', 'b']);
    expectNoResolves();
  });

  it('lets the organizer add a local profile that can see the event', async () => {
    findProfile.mockResolvedValue(profile('target'));
    const result = await validateEventCoOrganizers({
      caller: caller('organizer'),
      organizerId: 'organizer',
      post: publicPost(),
      previous: [],
      next: ['target'],
    });
    expect(result).toEqual(['target']);
    expect(findProfile).toHaveBeenCalledWith('target');
  });

  it('rejects a caller that is neither organizer, co-organizer, nor role-level', async () => {
    findProfile.mockResolvedValue(profile('target'));
    await expectError(
      validateEventCoOrganizers({
        caller: caller('stranger', [{ capabilities: { add: [] } }]),
        organizerId: 'organizer',
        post: publicPost(),
        previous: [],
        next: ['target'],
      }),
      'error.eventCoOrganizersForbidden',
    );
  });

  it('lets a co-organizer add another local profile', async () => {
    findProfile.mockResolvedValue(profile('third'));
    const result = await validateEventCoOrganizers({
      caller: caller('co1'),
      organizerId: 'organizer',
      post: publicPost(),
      previous: ['co1'],
      next: ['co1', 'third'],
    });
    expect(result).toEqual(['co1', 'third']);
  });

  it('lets a co-organizer step down (remove self only)', async () => {
    // The remaining list entry (`co2`) is re-validated like any other target.
    findProfile.mockImplementation(async (id: string) => profile(id));
    const previous = ['co1', 'co2'];
    const result = await validateEventCoOrganizers({
      caller: caller('co1'),
      organizerId: 'organizer',
      post: publicPost(),
      previous,
      next: ['co2'],
    });
    // The self-remove diff yields exactly one fewer entry.
    expect(result).toEqual(['co2']);
    expect(result.length).toBe(previous.length - 1);
  });

  it('blocks a co-organizer from removing another co-organizer', async () => {
    await expectError(
      validateEventCoOrganizers({
        caller: caller('co1'),
        organizerId: 'organizer',
        post: publicPost(),
        previous: ['co1', 'co2'],
        next: ['co1', 'third'],
      }),
      'error.eventCoOrganizersForbidden',
    );
  });

  it('lets a role-level caller (core-posts-update) change the list', async () => {
    findProfile.mockResolvedValue(profile('target'));
    const result = await validateEventCoOrganizers({
      caller: caller('admin', [
        { capabilities: { add: ['core-posts-update'] } },
      ]),
      organizerId: 'organizer',
      post: publicPost(),
      previous: ['co1'],
      next: ['target'],
    });
    expect(result).toEqual(['target']);
  });

  it('rejects an unknown target id', async () => {
    findProfile.mockResolvedValue(null);
    await expectError(
      validateEventCoOrganizers({
        caller: caller('organizer'),
        organizerId: 'organizer',
        post: publicPost(),
        previous: [],
        next: ['ghost'],
      }),
      'error.eventCoOrganizerInvalid',
    );
  });

  it('rejects a federated target', async () => {
    findProfile.mockResolvedValue(profile('fed', 'federated'));
    await expectError(
      validateEventCoOrganizers({
        caller: caller('organizer'),
        organizerId: 'organizer',
        post: publicPost(),
        previous: [],
        next: ['fed'],
      }),
      'error.eventCoOrganizerInvalid',
    );
  });

  it('rejects a local target that cannot see a group event', async () => {
    findProfile.mockResolvedValue(profile('outsider'));
    getGroupRelationships.mockReturnValue(['none']);
    await expectError(
      validateEventCoOrganizers({
        caller: caller('organizer'),
        organizerId: 'organizer',
        post: groupPost(),
        previous: [],
        next: ['outsider'],
      }),
      'error.eventCoOrganizerInvisible',
    );
  });

  it('allows a local target that is a member of the event group', async () => {
    findProfile.mockResolvedValue(profile('member'));
    getGroupRelationships.mockReturnValue(['member']);
    const result = await validateEventCoOrganizers({
      caller: caller('organizer'),
      organizerId: 'organizer',
      post: groupPost(),
      previous: [],
      next: ['member'],
    });
    expect(result).toEqual(['member']);
  });

  it('accepts any local target on a public event without a group-member check', async () => {
    findProfile.mockResolvedValue(profile('anyone'));
    const result = await validateEventCoOrganizers({
      caller: caller('organizer'),
      organizerId: 'organizer',
      post: publicPost(),
      previous: [],
      next: ['anyone'],
    });
    expect(result).toEqual(['anyone']);
    // The group-membership gate must never run for public/local events.
    expect(getGroupRelationships).not.toHaveBeenCalled();
  });

  it('accepts any local target on a local event without a group-member check', async () => {
    findProfile.mockResolvedValue(profile('anyone'));
    const result = await validateEventCoOrganizers({
      caller: caller('organizer'),
      organizerId: 'organizer',
      post: {
        id: 'p1',
        visibility: 'local' as const,
        audienceIds: ['organizer'],
        jamModeratorIds: [],
      },
      previous: [],
      next: ['anyone'],
    });
    expect(result).toEqual(['anyone']);
    expect(getGroupRelationships).not.toHaveBeenCalled();
  });

  it('skips validating the caller id itself (self-add needs no lookup)', async () => {
    // The organizer naming themselves is allowed by design: the caller-skip
    // path must not resolve the caller (it would 422 on an unknown id), and
    // the other entries are still validated.
    findProfile.mockResolvedValue(profile('target'));
    const result = await validateEventCoOrganizers({
      caller: caller('organizer'),
      organizerId: 'organizer',
      post: publicPost(),
      previous: [],
      next: ['organizer', 'target'],
    });
    expect(result).toEqual(['organizer', 'target']);
    expect(findProfile).not.toHaveBeenCalledWith('organizer');
    expect(findProfile).toHaveBeenCalledTimes(1);
  });

  it('still rejects an unknown non-caller target when the caller id is present', async () => {
    findProfile.mockResolvedValue(null);
    await expectError(
      validateEventCoOrganizers({
        caller: caller('organizer'),
        organizerId: 'organizer',
        post: publicPost(),
        previous: [],
        next: ['organizer', 'ghost'],
      }),
      'error.eventCoOrganizerInvalid',
    );
  });

  it('rejects a local target outside the audience of a direct event', async () => {
    // A direct post is only readable by its audience, so a co-organizer
    // outside it could never read the event — the write must be rejected.
    findProfile.mockResolvedValue(profile('outsider'));
    await expectError(
      validateEventCoOrganizers({
        caller: caller('organizer'),
        organizerId: 'organizer',
        post: directPost(['organizer', 'att-1']),
        previous: [],
        next: ['outsider'],
      }),
      'error.eventCoOrganizerInvisible',
    );
  });

  it('accepts a local target that is in the audience of a direct event', async () => {
    findProfile.mockResolvedValue(profile('att-1'));
    const result = await validateEventCoOrganizers({
      caller: caller('organizer'),
      organizerId: 'organizer',
      post: directPost(['organizer', 'att-1', 'att-2']),
      previous: [],
      next: ['att-1'],
    });
    expect(result).toEqual(['att-1']);
  });

  it('accepts the creator themselves on a direct event (always in the audience)', async () => {
    // The caller-skip path: the creator is never resolved and cannot fail
    // the audience gate — they are always a member of the audience edge.
    const result = await validateEventCoOrganizers({
      caller: caller('organizer'),
      organizerId: 'organizer',
      post: directPost(['organizer']),
      previous: [],
      next: ['organizer'],
    });
    expect(result).toEqual(['organizer']);
    expect(findProfile).not.toHaveBeenCalled();
  });

  it('lets a jam moderator add a local profile (same authority as RSVP management)', async () => {
    findProfile.mockResolvedValue(profile('target'));
    const result = await validateEventCoOrganizers({
      caller: caller('jam-mod'),
      organizerId: 'organizer',
      post: publicPost(['organizer'], ['jam-mod']),
      previous: [],
      next: ['target'],
    });
    expect(result).toEqual(['target']);
  });

  it('lets a jam moderator step down (remove self only)', async () => {
    // The remaining list entry (`co1`) is re-validated like any other target.
    findProfile.mockImplementation(async (id: string) => profile(id));
    const result = await validateEventCoOrganizers({
      caller: caller('jam-mod'),
      organizerId: 'organizer',
      post: publicPost(['organizer'], ['jam-mod']),
      previous: ['co1', 'jam-mod'],
      next: ['co1'],
    });
    expect(result).toEqual(['co1']);
  });

  it('blocks a jam moderator from removing another co-organizer', async () => {
    await expectError(
      validateEventCoOrganizers({
        caller: caller('jam-mod'),
        organizerId: 'organizer',
        post: publicPost(['organizer'], ['jam-mod']),
        previous: ['co1', 'co2'],
        next: ['co2'],
      }),
      'error.eventCoOrganizersForbidden',
    );
  });

  it('does not admit a caller that is no longer a listed jam moderator', async () => {
    findProfile.mockResolvedValue(profile('target'));
    await expectError(
      validateEventCoOrganizers({
        caller: caller('demoted-mod'),
        organizerId: 'organizer',
        post: publicPost(['organizer'], ['jam-mod']),
        previous: [],
        next: ['target'],
      }),
      'error.eventCoOrganizersForbidden',
    );
  });
});

describe('canSeeEvent (direct-event audience gate)', () => {
  it('rejects every local target for a direct event with an empty audience edge', () => {
    // A direct post with no audience edge is readable by nobody — including
    // the organizer — so no one qualifies as a co-organizer. (The organizer
    // still edits via the caller-skip path, which never calls canSeeEvent.)
    expect(canSeeEvent(profile('organizer'), directPost([]))).toBe(false);
    expect(canSeeEvent(profile('att-1'), directPost([]))).toBe(false);
  });

  it('accepts a target in the audience and rejects one outside it', () => {
    expect(
      canSeeEvent(profile('att-1'), directPost(['organizer', 'att-1'])),
    ).toBe(true);
    expect(
      canSeeEvent(profile('outsider'), directPost(['organizer', 'att-1'])),
    ).toBe(false);
  });

  it('accepts any local target for public and local events', () => {
    expect(canSeeEvent(profile('att-1'), publicPost())).toBe(true);
    expect(
      canSeeEvent(profile('att-1'), {
        ...directPost(),
        visibility: 'local',
      } as never),
    ).toBe(true);
  });
});
