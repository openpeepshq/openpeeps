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

const P = '01970000-0000-7000-8000-000000000004';
const Q = '01970000-0000-7000-8000-000000000005';

// `execute` calls resolve in invocation order: findReplyRootId first, then
// the leaver walk (always runs for a reply in a direct conversation — a
// stale audience that matches the root's participants exactly is exactly
// the stale-composer shape the walk must catch).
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
  it('returns a healthy 1:1 reply audience unchanged', async () => {
    const root = dbPost(ROOT_ID, A, [A, B]);
    vi.mocked(postsMapping.find).mockResolvedValue(root);
    const { db, callCount } = makeDb([[{ node_id: ROOT_ID }], []]);

    const result = await resolveOneToOneAudience(db, {
      creator: profile(A),
      baseAudience: [profile(A), profile(B)],
      ...replyTo(dbPost(REPLY_ID, A, [A, B])),
      content: 'hello',
    });

    expect(result).toEqual([profile(A), profile(B)]);
    expect(callCount()).toBe(2); // findReplyRootId + leaver walk
  });

  it('re-adds the creator to a sender-out reply', async () => {
    // Pre-fix composer: the root and the reply both lack their creator.
    vi.mocked(postsMapping.find).mockResolvedValue(
      dbPost(ROOT_ID, P, [Q, P]),
    );
    const { db, callCount } = makeDb([[{ node_id: ROOT_ID }], []]);

    const base = [profile(Q)];
    const result = await resolveOneToOneAudience(db, {
      creator: profile(P),
      baseAudience: base,
      ...replyTo(dbPost(REPLY_ID, P, [Q])),
      content: 'hello',
    });

    expect(result).toEqual([profile(Q), profile(P)]);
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
    const { db } = makeDb([[{ node_id: ROOT_ID }], [{ creator_id: B }]]);

    const base = [profile(A)];
    const result = await resolveOneToOneAudience(db, {
      creator: profile(B),
      baseAudience: base,
      ...replyTo(dbPost(REPLY_ID, B, [A])),
      content: '',
    });

    expect(result).toEqual(base);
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

    expect(result).toEqual(base);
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
    vi.mocked(postsMapping.find).mockResolvedValue({
      ...dbPost(ROOT_ID, A, [B, C]),
      visibility: 'public',
    } as DbPost);
    const { db, callCount } = makeDb([[{ node_id: ROOT_ID }]]);

    const base = [profile(B)];
    const result = await resolveOneToOneAudience(db, {
      creator: profile(A),
      baseAudience: base,
      ...replyTo(dbPost(REPLY_ID, A, [B])),
      content: 'hello',
    });

    expect(result).toBe(base);
    expect(callCount()).toBe(1);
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

    expect(result).toEqual([profile(A), profile(C), { id: B }]);
  });

  it('hydrates the root creator from the root post when re-adding them', async () => {
    vi.mocked(postsMapping.find).mockResolvedValue(dbPost(ROOT_ID, A, [B]));
    const { db } = makeDb([[{ node_id: ROOT_ID }], []]);

    const result = await resolveOneToOneAudience(db, {
      creator: profile(C),
      baseAudience: [profile(C)],
      ...replyTo(dbPost(REPLY_ID, C, [])),
      content: 'hello',
    });

    expect(result).toEqual([profile(C), profile(B), profile(A)]);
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

  it('drops a non-participant extra member from a group reply (#2476)', async () => {
    // Group root A+B; a stale client list still carries third party C.
    vi.mocked(postsMapping.find).mockResolvedValue(
      dbPost(ROOT_ID, A, [A, B]),
    );
    const { db } = makeDb([[{ node_id: ROOT_ID }], []]);

    const result = await resolveOneToOneAudience(db, {
      creator: profile(A),
      baseAudience: [profile(A), profile(B), profile(C)],
      ...replyTo(dbPost(REPLY_ID, A, [A, B, C])),
      content: 'hello',
    });

    expect(result).toEqual([profile(A), profile(B)]);
  });

  it('drops a leaver from a group reply and re-adds the other participants', async () => {
    // C left: the leave note's audience is A+B. The client still sends the
    // old full list; the reply goes to A+B only.
    vi.mocked(postsMapping.find).mockResolvedValue(
      dbPost(ROOT_ID, A, [A, B, C]),
    );
    const { db } = makeDb([[{ node_id: ROOT_ID }], [{ creator_id: C }]]);

    const result = await resolveOneToOneAudience(db, {
      creator: profile(A),
      baseAudience: [profile(A), profile(B), profile(C)],
      ...replyTo(dbPost(REPLY_ID, A, [A, B])),
      content: 'hello',
    });

    expect(result).toEqual([profile(A), profile(B)]);
  });

  it('keeps excluding the leaver once a later message is the newest post', async () => {
    // After the first post-leave message, isConversationLeavePost(lastPost)
    // is false — the member-based walk still finds C's leave note.
    vi.mocked(postsMapping.find).mockResolvedValue(
      dbPost(ROOT_ID, A, [A, B, C]),
    );
    const { db } = makeDb([[{ node_id: ROOT_ID }], [{ creator_id: C }]]);

    const result = await resolveOneToOneAudience(db, {
      creator: profile(B),
      baseAudience: [profile(A), profile(B)],
      ...replyTo(dbPost(REPLY_ID, A, [A, B])),
      content: 'hello',
    });

    expect(result).toEqual([profile(A), profile(B)]);
  });

  it('does not re-add a leaver who sends a later message themselves', async () => {
    // A historical leaver reaching an internal send path must not re-add
    // themselves even with a normal message.
    vi.mocked(postsMapping.find).mockResolvedValue(
      dbPost(ROOT_ID, A, [A, B, C]),
    );
    const { db } = makeDb([[{ node_id: ROOT_ID }], [{ creator_id: C }]]);

    const result = await resolveOneToOneAudience(db, {
      creator: profile(C),
      baseAudience: [profile(A), profile(B)],
      ...replyTo(dbPost(REPLY_ID, A, [A, B])),
      content: 'hello',
    });

    expect(result).toEqual([profile(A), profile(B)]);
  });

  it('keeps the leave note itself outside its author in a group', async () => {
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
});
