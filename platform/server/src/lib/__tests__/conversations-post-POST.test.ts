import { beforeEach, describe, expect, it, vi } from 'vitest';

// Unit-level test of the conversation-post endpoint's audience handling.
// Since #2476 the endpoint no longer filters leave-post authors itself: it
// hands the inherited (or client-supplied) audience to `createPost`, and the
// mutation layer (resolveOneToOneAudience) rebuilds it from the thread's
// membership — intersecting with the root's participants and subtracting
// leavers. The endpoint's external dependencies — auth (`#lib/auth`) and
// the DB-backed post lookups + createPost (`@openpeepshq/core/*`) — are
// mocked while the endpoint's own branch logic runs unmocked.
vi.mock('#lib/auth', () => ({
  ensureLocalProfile: vi.fn(async () => ({ id: 'profile-1' })),
  ensureScope: vi.fn(async () => undefined),
  ensurePostCapabilities: vi.fn(async () => undefined),
}));

vi.mock('@openpeepshq/core/posts', () => ({
  createPost: vi.fn(async () => ({ id: 'new-post' }) as never),
  findPost: vi.fn(),
  findLatestOneToOnePostId: vi.fn(),
  findLatestThreadPostId: vi.fn(),
  findPostsForAuth: vi.fn(),
}));

import {
  createPost,
  findLatestOneToOnePostId,
  findLatestThreadPostId,
  findPostsForAuth,
  findPost,
} from '@openpeepshq/core/posts';
import {
  apiEndpoint,
  Param,
} from '../../api/openpeeps/core/v1/conversations/[conversationId]/posts/POST';

const event = { context: { authData: {} } } as never;

// Post ids in the fixtures must be uuid-shaped: the endpoint's `Param` takes
// `conversationId: z.uuid()` (the root post's id), so every fixture the
// endpoint hands to `findPost` should satisfy the real contract.
const UUID_ROOT_ID = '44444444-4444-4444-8444-444444444444';
const UUID_LAST_ID = '55555555-5555-4555-8555-555555555555';

/** A 1:1 DM root: two participants, so the thread is a one-to-one conversation. */
const dmRoot = () =>
  ({
    id: UUID_ROOT_ID,
    visibility: 'direct',
    type: 'note',
    profile: { id: 'profile-1' },
    audience: [{ id: 'profile-1' }, { id: 'other-1' }],
  }) as never;

/** A group DM root: three participants. */
const groupRoot = () =>
  ({
    id: UUID_ROOT_ID,
    visibility: 'direct',
    type: 'note',
    profile: { id: 'profile-1' },
    audience: [
      { id: 'profile-1' },
      { id: 'other-1' },
      { id: '22222222-2222-4222-8222-222222222222' },
    ],
  }) as never;

/** The newest post of the thread; `leaverOut` models a leave post. */
const lastPost = (leaverId: string, leaverOut: boolean) =>
  ({
    id: UUID_LAST_ID,
    inReplyToId: UUID_ROOT_ID,
    profile: { id: leaverId },
    // Leave posts exclude their author from the audience; normal posts don't.
    audience: leaverOut
      ? [{ id: 'profile-1' }]
      : [{ id: 'profile-1' }, { id: leaverId }],
  }) as never;

/** Full public-profile objects, valid for the endpoint's `audience` input. */
const profile = (id: string, handle: string) =>
  ({
    id,
    type: 'local',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    handle,
    displayName: `Display ${handle}`,
  }) as never;

const ME = profile('11111111-1111-4111-8111-111111111111', 'me');
const OTHER = profile('22222222-2222-4222-8222-222222222222', 'other');
const UUID_POST_ID = '33333333-3333-4333-8333-333333333333';

const replyInput = (extra: Record<string, unknown> = {}) => ({
  visibility: 'direct',
  type: 'note',
  data: { type: 'note', content: 'https://community.example/posts/src' },
  ...extra,
});

const call = (extra?: Record<string, unknown>) =>
  apiEndpoint.handle({
    body: replyInput(extra),
    query: {},
    param: { conversationId: UUID_ROOT_ID },
    event,
  });

beforeEach(() => {
  vi.mocked(createPost).mockReset();
  vi.mocked(findPost).mockReset();
  vi.mocked(findLatestOneToOnePostId).mockReset();
  vi.mocked(findPostsForAuth).mockReset();
  vi.mocked(createPost).mockResolvedValue({ id: 'new-post' } as never);
  vi.mocked(findPost).mockResolvedValueOnce(dmRoot());
  vi.mocked(findLatestOneToOnePostId).mockResolvedValue(UUID_LAST_ID);
});

describe('POST /conversations/:id/posts leaver handling (#2476)', () => {
  it('passes the inherited audience through unchanged; the mutation layer owns leaver exclusion', async () => {
    // The newest post is a leave post (its audience lacks its author). The
    // endpoint no longer filters the audience itself —
    // resolveOneToOneAudience rebuilds it from the thread's membership.
    vi.mocked(findPostsForAuth).mockResolvedValue([lastPost('other-1', true)]);

    await expect(call()).resolves.toEqual({ id: 'new-post' });

    expect(vi.mocked(createPost)).toHaveBeenCalledWith(
      expect.anything(),
      { id: 'profile-1' },
      expect.objectContaining({ visibility: 'direct' }),
      expect.objectContaining({
        inReplyToId: UUID_LAST_ID,
        audience: [{ id: 'profile-1' }],
      }),
    );
  });

  it('passes the full audience through when the newest post is not a leave post', async () => {
    vi.mocked(findPostsForAuth).mockResolvedValue([lastPost('other-1', false)]);

    await expect(call()).resolves.toEqual({ id: 'new-post' });

    expect(vi.mocked(createPost)).toHaveBeenCalledWith(
      expect.anything(),
      { id: 'profile-1' },
      expect.objectContaining({ visibility: 'direct' }),
      expect.objectContaining({
        inReplyToId: UUID_LAST_ID,
        audience: [{ id: 'profile-1' }, { id: 'other-1' }],
      }),
    );
  });

  it('passes a stale explicit audience through without endpoint filtering', async () => {
    // A group conversation someone left: the stale client list still names
    // the leaver (OTHER). The endpoint hands it to createPost as-is; the
    // member-based rebuild in resolveOneToOneAudience is the single
    // enforcement point that subtracts leavers.
    vi.mocked(findPost).mockResolvedValueOnce(groupRoot());
    vi.mocked(findLatestThreadPostId).mockResolvedValueOnce(UUID_LAST_ID);
    vi.mocked(findPostsForAuth).mockResolvedValue([
      lastPost('22222222-2222-4222-8222-222222222222', true),
    ]);

    await expect(call({ audience: [ME, OTHER] })).resolves.toEqual({
      id: 'new-post',
    });
    expect(vi.mocked(createPost)).toHaveBeenCalledWith(
      expect.anything(),
      { id: 'profile-1' },
      expect.objectContaining({ visibility: 'direct' }),
      expect.objectContaining({
        inReplyToId: UUID_LAST_ID,
        audience: [ME, OTHER],
      }),
    );
  });

  it('403s when the caller is not in the newest post audience (leaver posting)', async () => {
    // The leave post (authored by the caller) is the newest post and its
    // audience lacks the caller: the pre-existing participation check
    // rejects a leaver's own POST before any audience handling runs.
    vi.mocked(findPostsForAuth).mockResolvedValue([
      {
        id: UUID_LAST_ID,
        inReplyToId: UUID_ROOT_ID,
        // creatorId: the leave note's author must count as a participant
        // for the 1:1 branch (`isOneToOneDm` on the leave note itself).
        creatorId: 'profile-1',
        profile: { id: 'profile-1' },
        audience: [{ id: 'other-1' }],
      } as never,
    ]);

    await expect(call()).rejects.toMatchObject({ status: 403 });
    expect(vi.mocked(createPost)).not.toHaveBeenCalled();
  });

  it('pins the endpoint contract against schema drift', () => {
    // conversationId must be a uuid, like the sibling conversation
    // endpoints — a malformed id is a validation error, not a 500 from
    // findPost.
    expect(() => Param.parse({ conversationId: UUID_POST_ID })).not.toThrow();
    expect(() => Param.parse({ conversationId: 'not-a-uuid' })).toThrow();
  });
});
