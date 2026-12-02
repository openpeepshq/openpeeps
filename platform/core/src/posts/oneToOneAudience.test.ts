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
// the leaver walk (only when a participant is missing from the audience).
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
  it('returns a healthy 1:1 reply audience unchanged, without a leaver walk', async () => {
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
    expect(callCount()).toBe(1); // only findReplyRootId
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
    const { db } = makeDb([[{ node_id: ROOT_ID }], [{ creator_id: B }]]);

    const base = [profile(A)];
    const result = await resolveOneToOneAudience(db, {
      creator: profile(B),
      baseAudience: base,
      ...replyTo(dbPost(REPLY_ID, B, [A])),
      content: '',
    });

    expect(result).toBe(base);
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

  it('leaves a reply whose root is not a 1:1 conversation unchanged', async () => {
    vi.mocked(postsMapping.find).mockResolvedValue(dbPost(ROOT_ID, A, [B, C]));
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
});
