import { describe, expect, it, vi } from 'vitest';
import type { DbPost, Profile } from '@openpeepshq/common/types';
import type { PgDb } from '../db/pg/client';
import { postsMapping } from './mapping';
import { resolveOneToOneAudience } from './oneToOneAudience';

vi.mock('./mapping', () => ({
  postsMapping: { find: vi.fn() },
}));

const A = '01970000-0000-7000-8000-000000000001';
const B = '01970000-0000-7000-8000-000000000002';
const C = '01970000-0000-7000-8000-000000000003';
const ROOT_ID = '01970000-0000-7000-8000-000000000010';
const REPLY_ID = '01970000-0000-7000-8000-000000000011';

const profile = (id: string) => ({ id }) as Profile;

const dbPost = (id: string, creatorId: string, audienceIds: string[]): DbPost =>
  ({
    id,
    visibility: 'direct',
    creatorId,
    profile: { id: creatorId },
    audience: audienceIds.map((memberId) => ({ id: memberId })),
  }) as unknown as DbPost;

// `execute` calls resolve in invocation order: findReplyRootId first, then
// the leaver walk (every direct reply runs it — the suite asserts this
// callCount on healthy audiences too).
const makeDb = (executeResults: Record<string, unknown>[][]) => {
  let calls = 0;
  const db = {
    execute: async () => ({
      rows: executeResults[calls++] ?? [],
    }),
  } as unknown as PgDb;
  return { db, callCount: () => calls };
};

const replyTo = (repliedToPost: DbPost) => ({
  inReplyToId: REPLY_ID,
  repliedToPost,
});

describe('resolveOneToOneAudience', () => {
  it('returns a healthy 1:1 reply audience unchanged, leaver walk still runs', async () => {
    const root = dbPost(ROOT_ID, A, [A, B]);
    vi.mocked(postsMapping.find).mockResolvedValue(root);
    const { db, callCount } = makeDb([[{ node_id: ROOT_ID }]]);

    const base = [profile(A), profile(B)];
    const result = await resolveOneToOneAudience(db, {
      creator: profile(A),
      baseAudience: base,
      ...replyTo(dbPost(REPLY_ID, A, [A, B])),
      content: 'hello',
    });

    expect(result).toBe(base);
    expect(callCount()).toBe(2); // findReplyRootId + leaver walk
  });

  it('re-adds the creator to a sender-out reply', async () => {
    // Pre-fix composer: the root and the reply both lack their creator.
    vi.mocked(postsMapping.find).mockResolvedValue(dbPost(ROOT_ID, A, [B]));
    const { db, callCount } = makeDb([[{ node_id: ROOT_ID }], []]);

    const base = [profile(B)];
    const result = await resolveOneToOneAudience(db, {
      creator: profile(A),
      baseAudience: base,
      ...replyTo(dbPost(REPLY_ID, A, [B])),
      content: 'hello',
    });

    expect(result).toEqual([profile(B), profile(A)]);
    expect(callCount()).toBe(2); // findReplyRootId + leaver walk
  });

  it('re-adds the missing partner to a self-only reply (heals propagation)', async () => {
    vi.mocked(postsMapping.find).mockResolvedValue(dbPost(ROOT_ID, A, [A, B]));
    const { db } = makeDb([[{ node_id: ROOT_ID }], []]);

    const result = await resolveOneToOneAudience(db, {
      creator: profile(A),
      baseAudience: [profile(A)],
      ...replyTo(dbPost(REPLY_ID, A, [A])),
      content: 'hi',
    });

    expect(result).toEqual([{ id: A }, { id: B }]);
  });

  it('leaves a leave note untouched', async () => {
    vi.mocked(postsMapping.find).mockResolvedValue(dbPost(ROOT_ID, A, [A, B]));
    // The thread already carries a leave note by B.
    const { db, callCount } = makeDb([
      [{ node_id: ROOT_ID }],
      [{ creator_id: B }],
    ]);

    const base = [profile(A)];
    const result = await resolveOneToOneAudience(db, {
      creator: profile(B),
      baseAudience: base,
      ...replyTo(dbPost(REPLY_ID, B, [A])),
      content: '',
    });

    expect(result).toBe(base);
    expect(callCount()).toBe(2); // findReplyRootId + leaver walk
  });

  it('does not re-add a partner who left the conversation', async () => {
    vi.mocked(postsMapping.find).mockResolvedValue(dbPost(ROOT_ID, A, [A, B]));
    // The thread carries a leave note by B; A replies with the inherited
    // audience of the leave note.
    const { db } = makeDb([[{ node_id: ROOT_ID }], [{ creator_id: B }]]);

    const base = [profile(A)];
    const result = await resolveOneToOneAudience(db, {
      creator: profile(A),
      baseAudience: base,
      ...replyTo(dbPost(REPLY_ID, B, [A])),
      content: 'hi',
    });

    expect(result).toBe(base);
  });

  it('adds the creator to a fresh root that omits it', async () => {
    const { db, callCount } = makeDb([]);

    const result = await resolveOneToOneAudience(db, {
      creator: profile(A),
      baseAudience: [profile(B)],
      inReplyToId: null,
      repliedToPost: null,
      content: 'hello',
    });

    expect(result).toEqual([profile(B), profile(A)]);
    expect(callCount()).toBe(0);
  });

  it('leaves a fresh root whose audience is healthy unchanged', async () => {
    const { db } = makeDb([]);
    const base = [profile(A), profile(B)];

    const result = await resolveOneToOneAudience(db, {
      creator: profile(A),
      baseAudience: base,
      inReplyToId: null,
      repliedToPost: null,
      content: 'hello',
    });

    expect(result).toBe(base);
  });

  it('leaves a self-DM (1 participant) unchanged', async () => {
    const { db } = makeDb([]);
    const base = [profile(A)];

    const result = await resolveOneToOneAudience(db, {
      creator: profile(A),
      baseAudience: base,
      inReplyToId: null,
      repliedToPost: null,
      content: 'hello',
    });

    expect(result).toBe(base);
  });

  it('leaves a group DM (3+ participants) unchanged', async () => {
    const { db } = makeDb([]);
    const base = [profile(B), profile(C)];

    const result = await resolveOneToOneAudience(db, {
      creator: profile(A),
      baseAudience: base,
      inReplyToId: null,
      repliedToPost: null,
      content: 'hello',
    });

    expect(result).toBe(base);
  });

  it('leaves a reply whose root is not a direct conversation unchanged', async () => {
    // Non-direct root: base passes through unchanged.
    vi.mocked(postsMapping.find).mockResolvedValue({
      ...dbPost(ROOT_ID, A, [B, C]),
      visibility: 'public',
    } as unknown as DbPost);
    const { db, callCount } = makeDb([[{ node_id: ROOT_ID }]]);

    const base = [profile(B)];
    const result = await resolveOneToOneAudience(db, {
      creator: profile(A),
      baseAudience: base,
      ...replyTo(dbPost(REPLY_ID, A, [B])),
      content: 'hello',
    });

    expect(result).toBe(base);
    expect(callCount()).toBe(1); // non-direct root: no leaver walk
  });

  it('returns base unchanged for a self-DM root (single root participant)', async () => {
    // A root whose participant set is only its creator (self-DM) is not a
    // 1:1 conversation: the reply passes through without a leaver walk.
    vi.mocked(postsMapping.find).mockResolvedValue(dbPost(ROOT_ID, A, [A]));
    const { db, callCount } = makeDb([[{ node_id: ROOT_ID }]]);

    const base = [profile(A)];
    const result = await resolveOneToOneAudience(db, {
      creator: profile(A),
      baseAudience: base,
      ...replyTo(dbPost(REPLY_ID, A, [A])),
      content: 'hello',
    });

    expect(result).toBe(base);
    expect(callCount()).toBe(1); // findReplyRootId only — no leaver walk
  });

  it('heals a group reply audience to the root membership', async () => {
    vi.mocked(postsMapping.find).mockResolvedValue(
      dbPost(ROOT_ID, A, [A, B, C]),
    );
    const { db } = makeDb([[{ node_id: ROOT_ID }], []]);

    const result = await resolveOneToOneAudience(db, {
      creator: profile(A),
      baseAudience: [profile(B)],
      ...replyTo(dbPost(REPLY_ID, A, [B])),
      content: 'hello',
    });

    expect(result).toEqual([profile(B), profile(A), profile(C)]);
  });

  it('adds the conversation pair to a third-party replier', async () => {
    vi.mocked(postsMapping.find).mockResolvedValue(dbPost(ROOT_ID, A, [A, B]));
    const { db } = makeDb([[{ node_id: ROOT_ID }], []]);

    const result = await resolveOneToOneAudience(db, {
      creator: profile(C),
      baseAudience: [profile(A), profile(C)],
      ...replyTo(dbPost(REPLY_ID, C, [A])),
      content: 'hello',
    });

    expect(result).toEqual([profile(A), { id: B }, profile(C)]);
  });

  it('does not re-add a leaver for a third-party replier', async () => {
    vi.mocked(postsMapping.find).mockResolvedValue(dbPost(ROOT_ID, A, [A, B]));
    const { db } = makeDb([[{ node_id: ROOT_ID }], [{ creator_id: B }]]);

    const result = await resolveOneToOneAudience(db, {
      creator: profile(C),
      baseAudience: [profile(A), profile(C)],
      ...replyTo(dbPost(REPLY_ID, C, [A])),
      content: 'hello',
    });

    expect(result).toEqual([profile(A), profile(C)]);
  });

  it('excludes a group leaver from a stale full-participant audience', async () => {
    // The issue's scenario: a group of three, C leaves (leave note authored
    // by C), then A's stale composer still sends the full old list
    // [A, B, C] — exactly the root's participant set, so a set-equality
    // fast path would miss it. The member-based rule must subtract C.
    vi.mocked(postsMapping.find).mockResolvedValue(
      dbPost(ROOT_ID, A, [A, B, C]),
    );
    const { db } = makeDb([[{ node_id: ROOT_ID }], [{ creator_id: C }]]);

    const result = await resolveOneToOneAudience(db, {
      creator: profile(A),
      baseAudience: [profile(A), profile(B), profile(C)],
      ...replyTo(dbPost(REPLY_ID, A, [A, B, C])),
      content: 'hello',
    });

    expect(result).toEqual([profile(A), profile(B)]);
  });

  it('keeps a leaver out of every later group reply', async () => {
    // After one post-leave message the newest post is no longer the leave
    // note, so author-keyed detection would stop working; the member-based
    // walk keeps excluding C no matter how many replies follow.
    vi.mocked(postsMapping.find).mockResolvedValue(
      dbPost(ROOT_ID, A, [A, B, C]),
    );
    const { db } = makeDb([[{ node_id: ROOT_ID }], [{ creator_id: C }]]);

    const result = await resolveOneToOneAudience(db, {
      creator: profile(B),
      baseAudience: [profile(A), profile(B)],
      ...replyTo(dbPost(REPLY_ID, B, [A, B])),
      content: 'still here',
    });

    expect(result).toEqual([profile(A), profile(B)]);
  });

  it('keeps the leave note itself in the marker-free shape', async () => {
    vi.mocked(postsMapping.find).mockResolvedValue(
      dbPost(ROOT_ID, A, [A, B, C]),
    );
    const { db } = makeDb([[{ node_id: ROOT_ID }], []]);

    const result = await resolveOneToOneAudience(db, {
      creator: profile(C),
      baseAudience: [profile(A), profile(B)],
      ...replyTo(dbPost(REPLY_ID, C, [A, B])),
      content: '',
    });

    expect(result).toEqual([profile(A), profile(B)]);
  });

  it('returns the passed-in audience unchanged on a healthy group reply', async () => {
    vi.mocked(postsMapping.find).mockResolvedValue(
      dbPost(ROOT_ID, A, [A, B, C]),
    );
    const { db, callCount } = makeDb([[{ node_id: ROOT_ID }], []]);

    const base = [profile(A), profile(B), profile(C)];
    const result = await resolveOneToOneAudience(db, {
      creator: profile(A),
      baseAudience: base,
      ...replyTo(dbPost(REPLY_ID, A, [A, B, C])),
      content: 'hello',
    });

    expect(result).toBe(base);
    expect(callCount()).toBe(2); // findReplyRootId + leaver walk
  });

  it('excludes a leaver even when the stale audience matches the parent audience', async () => {
    // The parent post predates the leave and its audience still names C;
    // a stale full list agrees with it set-for-set. No cheap set-equality
    // shortcut can tell this apart from a healthy reply, so the leaver walk
    // runs and the rebuild subtracts C.
    vi.mocked(postsMapping.find).mockResolvedValue(
      dbPost(ROOT_ID, A, [A, B, C]),
    );
    const { db } = makeDb([[{ node_id: ROOT_ID }], [{ creator_id: C }]]);

    const result = await resolveOneToOneAudience(db, {
      creator: profile(B),
      baseAudience: [profile(A), profile(B), profile(C)],
      ...replyTo(dbPost(REPLY_ID, B, [A, B, C])),
      content: 'hi',
    });

    expect(result).toEqual([profile(A), profile(B)]);
  });
});
