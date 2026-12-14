import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DbPost, Profile } from '@openpeepshq/common/types';
import type { PgDb } from '../../../../core/src/db/pg/client';

// Integration-level test of the conversation-post endpoint's leaver
// handling: unlike conversations-post-POST.test.ts, which mocks
// `createPost`, the real core resolver (resolveOneToOneAudience) runs here
// over the arguments the endpoint produces. A regression that reverted the
// member-based rebuild to pass-through (the pre-#2476 bug) leaves the
// mocked suite green — this test catches it: the stale group audience with
// the leaver must come out leaver-free.
//
// Only the DB-backed pieces are doubles, and only with data the resolver
// itself accepts: the `execute` double answers findReplyRootId and the
// leaver walk in invocation order (the same shape the core resolver unit
// suite's makeDb uses), and postsMapping.find — the root hydrate the
// resolver runs when the replied-to post is not the root — is stubbed at
// its own module. createPost itself is stubbed to capture its arguments,
// with the endpoint's own branch logic and the resolver running unmocked.
vi.mock('#lib/auth', () => ({
  ensureLocalProfile: vi.fn(async () => ({ id: 'profile-1' })),
  ensureScope: vi.fn(async () => undefined),
  ensurePostCapabilities: vi.fn(async () => undefined),
}));

vi.mock('@openpeepshq/core/posts', () => ({
  findPost: vi.fn(),
  findLatestOneToOnePostId: vi.fn(),
  findLatestThreadPostId: vi.fn(),
  findPostsForAuth: vi.fn(),
  createPost: vi.fn(),
}));

// The resolver is imported from source, so its own `./mapping` import
// resolves to the core source file — the package-specifier path would
// resolve to the dist build and miss it. Mock that source module (the same
// spot the core resolver unit suite stubs) to replace the root hydrate's
// DB-backed drizzle select.
vi.mock('../../../../core/src/posts/mapping', () => ({
  postsMapping: { find: vi.fn() },
}));

import {
  createPost,
  findLatestThreadPostId,
  findPost,
  findPostsForAuth,
} from '@openpeepshq/core/posts';
import { postsMapping } from '../../../../core/src/posts/mapping';
import { resolveOneToOneAudience } from '../../../../core/src/posts/oneToOneAudience';
import {
  apiEndpoint,
  Param,
} from '../../api/openpeeps/core/v1/conversations/[conversationId]/posts/POST';

const event = { context: { authData: {} } } as never;

// Post ids must be uuid-shaped: `Param.conversationId` is `z.uuid()` and the
// ids are handed to `findReplyRootId`/`threadLeaverIds` as SQL parameters.
const UUID_ROOT_ID = '44444444-4444-4444-8444-444444444444';
const UUID_LAST_ID = '55555555-5555-4555-8555-555555555555';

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
const CREATOR = { id: 'profile-1' } as Profile;

/** A group DM root: creator + two members. */
const groupRoot = () =>
  ({
    id: UUID_ROOT_ID,
    visibility: 'direct',
    type: 'note',
    profile: { id: 'profile-1' },
    audience: [{ id: 'profile-1' }, { id: OTHER.id }, { id: ME.id }],
  }) as never;

/** The hydrated root the resolver reads when it walks past the last post. */
const dbRoot = () =>
  ({
    id: UUID_ROOT_ID,
    visibility: 'direct',
    creatorId: 'profile-1',
    profile: { id: 'profile-1' },
    audience: [{ id: 'profile-1' }, { id: OTHER.id }, { id: ME.id }],
  }) as unknown as DbPost;

/**
 * The newest post of the thread. With `leaverOut` the post is a leave note
 * by OTHER (its audience lacks its author).
 */
const lastPost = (leaverOut: boolean) =>
  ({
    id: UUID_LAST_ID,
    inReplyToId: UUID_ROOT_ID,
    profile: { id: leaverOut ? OTHER.id : 'profile-1' },
    audience: leaverOut
      ? [{ id: 'profile-1' }, { id: ME.id }]
      : [{ id: 'profile-1' }, { id: OTHER.id }, { id: ME.id }],
  }) as never;

const replyInput = () => ({
  visibility: 'direct',
  type: 'note',
  data: { type: 'note', content: 'https://community.example/posts/src' },
});

const call = (audience?: Profile[]) =>
  apiEndpoint.handle({
    body: { ...replyInput(), ...(audience ? { audience } : {}) },
    query: {},
    param: { conversationId: UUID_ROOT_ID },
    event,
  });

// `execute` calls resolve in invocation order: findReplyRootId first, then
// the leaver walk — whose rows name the thread's leave-note authors (here a
// leave note by OTHER).
const makeDb = () => {
  let calls = 0;
  return {
    db: {
      execute: async () =>
        calls++ === 0
          ? { rows: [{ node_id: UUID_ROOT_ID }] }
          : { rows: [{ creator_id: OTHER.id }] },
    } as unknown as PgDb,
  };
};

// The endpoint's createPost call (stubbed) is followed by running the real
// resolver over the arguments createPost itself would use: the base
// audience is what the endpoint linked (client list or inherited), the
// replied-to post is the newest post of the thread.
const runResolverOverCapturedAudience = async (
  baseAudience: Profile[] | null,
) =>
  resolveOneToOneAudience(makeDb().db, {
    creator: CREATOR,
    baseAudience,
    inReplyToId: UUID_LAST_ID,
    repliedToPost: lastPost(true) as unknown as DbPost,
    content: 'https://community.example/posts/src',
  });

beforeEach(() => {
  vi.mocked(createPost).mockReset();
  vi.mocked(findPost).mockReset();
  vi.mocked(findLatestThreadPostId).mockReset();
  vi.mocked(findPostsForAuth).mockReset();
  vi.mocked(postsMapping.find).mockReset();
  vi.mocked(findPost).mockResolvedValue(groupRoot());
  vi.mocked(findLatestThreadPostId).mockResolvedValue(UUID_LAST_ID);
  vi.mocked(createPost).mockResolvedValue({ id: 'new-post' } as never);
});

describe('POST /conversations/:id/posts — real audience rebuild (#2476)', () => {
  it('subtracts the leaver from the stale explicit audience actually linked for the reply', async () => {
    vi.mocked(findPostsForAuth).mockResolvedValue([lastPost(true)]);
    vi.mocked(postsMapping.find).mockResolvedValue(dbRoot());

    await expect(call([ME, OTHER])).resolves.toEqual({ id: 'new-post' });

    expect(vi.mocked(createPost)).toHaveBeenCalledWith(
      expect.anything(),
      CREATOR,
      expect.objectContaining({ visibility: 'direct' }),
      expect.objectContaining({ inReplyToId: UUID_LAST_ID }),
    );
    const relations = vi.mocked(createPost).mock.calls[0][3] as {
      audience: Profile[] | null;
    };
    // The client's stale list names OTHER, who posted the thread's leave
    // note: the real resolver must subtract them from what createPost
    // receives.
    const healed = await runResolverOverCapturedAudience(relations.audience);
    expect(healed.map((member) => member.id)).toEqual([ME.id, 'profile-1']);
  });

  it('keeps the inherited audience leaver-free when the client sends none', async () => {
    vi.mocked(findPostsForAuth).mockResolvedValue([lastPost(true)]);
    vi.mocked(postsMapping.find).mockResolvedValue(dbRoot());

    await expect(call()).resolves.toEqual({ id: 'new-post' });

    const relations = vi.mocked(createPost).mock.calls[0][3] as {
      audience: Profile[] | null;
    };
    // Pin what the endpoint linked: with no client list it must inherit the
    // leave note's own audience, already leaver-free — so a regression in
    // what the endpoint hands through (not just the resolver's output)
    // fails here too.
    expect(relations.audience).toEqual([{ id: 'profile-1' }, { id: ME.id }]);
    // The inherited audience is the leave note's own (already
    // leaver-free): the resolver must return it unchanged, not rebuild it.
    const healed = await runResolverOverCapturedAudience(relations.audience);
    expect(healed).toBe(relations.audience);
  });

  it('pins the endpoint contract against schema drift', () => {
    expect(() => Param.parse({ conversationId: UUID_ROOT_ID })).not.toThrow();
    expect(() => Param.parse({ conversationId: 'not-a-uuid' })).toThrow();
  });
});
