import { beforeEach, describe, expect, it, vi } from 'vitest';

// Unit-level test of the conversation-post endpoint's audience handling.
// The endpoint hands the newest post's audience (or the caller-supplied one)
// to `createPost`; the mutation layer's resolveOneToOneAudience is the
// single enforcement point that rebuilds the audience from the
// conversation's own membership and strips leavers (issue #2476), so the
// endpoint's contract here is pass-through + its own 403s. The endpoint's
// external dependencies — auth (`#lib/auth`) and the DB-backed post lookups
// + createPost (`@openpeepshq/core/*`) — are mocked while the endpoint's own
// branch logic runs unmocked.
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
  findPostsForAuth,
  findPost,
} from '@openpeepshq/core/posts';
import { apiEndpoint } from '../../api/openpeeps/core/v1/conversations/[conversationId]/posts/POST';

const event = { context: { authData: {} } } as never;

/** A 1:1 DM root: two participants, so the thread is a one-to-one conversation. */
const dmRoot = () =>
  ({
    id: 'root-post',
    visibility: 'direct',
    type: 'note',
    profile: { id: 'profile-1' },
    audience: [{ id: 'profile-1' }, { id: 'other-1' }],
  }) as never;

/** The newest post of the thread; `leaverOut` models a leave post. */
const lastPost = (leaverId: string, leaverOut: boolean) =>
  ({
    id: 'last-post',
    inReplyToId: 'root-post',
    profile: { id: leaverId },
    // Leave posts exclude their author from the audience; normal posts don't.
    audience: leaverOut
      ? [{ id: 'profile-1' }]
      : [{ id: 'profile-1' }, { id: leaverId }],
  }) as never;

/** A group DM root: three participants. */
const groupRoot = () =>
  ({
    id: 'group-root',
    visibility: 'direct',
    type: 'note',
    profile: { id: 'profile-1' },
    audience: [{ id: 'profile-1' }, { id: 'other-1' }, { id: 'other-2' }],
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
const THIRD = profile('33333333-3333-4333-8333-333333333333', 'third');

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
    param: { conversationId: 'root-post' },
    event,
  });

beforeEach(() => {
  vi.mocked(createPost).mockReset();
  vi.mocked(findPost).mockReset();
  vi.mocked(findLatestOneToOnePostId).mockReset();
  vi.mocked(findPostsForAuth).mockReset();
  vi.mocked(createPost).mockResolvedValue({ id: 'new-post' } as never);
  vi.mocked(findPost).mockResolvedValueOnce(dmRoot());
  vi.mocked(findLatestOneToOnePostId).mockResolvedValue('last-post');
});

describe('POST /conversations/:id/posts audience handling (#2476)', () => {
  it('passes the newest post audience through on a leave post', async () => {
    vi.mocked(findPostsForAuth).mockResolvedValue([lastPost('other-1', true)]);

    await expect(call()).resolves.toEqual({ id: 'new-post' });

    // The audience is handed to createPost unchanged; the leaver strip
    // happens in the mutation layer (resolveOneToOneAudience).
    expect(vi.mocked(createPost)).toHaveBeenCalledWith(
      expect.anything(),
      { id: 'profile-1' },
      expect.objectContaining({ visibility: 'direct' }),
      expect.objectContaining({
        inReplyToId: 'last-post',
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
        inReplyToId: 'last-post',
        audience: [{ id: 'profile-1' }, { id: 'other-1' }],
      }),
    );
  });

  it('passes a stale supplied audience through for the mutation layer to fix', async () => {
    // The stale list still contains the leave post's author; filtering it is
    // resolveOneToOneAudience's job, so the endpoint no longer key-filters
    // on the last post's author.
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
        inReplyToId: 'last-post',
        audience: [ME, OTHER],
      }),
    );
  });

  it('passes the last post audience through for a group conversation', async () => {
    vi.mocked(findPost).mockReset();
    vi.mocked(findPost).mockResolvedValueOnce(groupRoot());
    vi.mocked(findLatestOneToOnePostId).mockReset();
    vi.mocked(findLatestOneToOnePostId).mockResolvedValue('group-last');
    vi.mocked(findPostsForAuth).mockResolvedValue([
      {
        id: 'group-last',
        inReplyToId: 'group-root',
        profile: { id: 'other-1' },
        audience: [{ id: 'profile-1' }, OTHER],
      } as never,
    ]);

    await expect(call({ audience: [ME, OTHER, THIRD] })).resolves.toEqual({
      id: 'new-post',
    });

    // The endpoint does not filter groups either: the stale third member
    // reaches createPost, which rebuilds the audience from membership.
    expect(vi.mocked(createPost)).toHaveBeenCalledWith(
      expect.anything(),
      { id: 'profile-1' },
      expect.objectContaining({ visibility: 'direct' }),
      expect.objectContaining({
        inReplyToId: 'group-last',
        audience: [ME, OTHER, THIRD],
      }),
    );
  });
});
