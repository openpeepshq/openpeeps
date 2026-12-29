import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import type { PgDb } from '../db/pg/client';
import {
  closePostgres,
  initPostgres,
  pgConnectionString,
  pgPool,
} from '../db/pg/client';
import { allpeepDb } from '../db';
import {
  countUnseenDirectPosts,
  countUnseenGroupPosts,
  listUnseenGroupPostIds,
  mergeOneToOneDirectCounts,
  queryUnseenPostCounts,
} from './unseenCounts';

type ExecuteResult = { rows: Record<string, unknown>[] };

const rowDb = (rows: Record<string, unknown>[]) =>
  ({
    execute: async () => ({ rows }) as ExecuteResult,
  }) as unknown as PgDb;

describe('countUnseenGroupPosts', () => {
  it('counts both top-level posts and replies per group', async () => {
    const db = rowDb([
      { group_id: 'g1', cnt: 3 }, // 2 top-level + 1 reply
      { group_id: 'g2', cnt: 1 }, // 1 reply only
    ]);
    const counts = await countUnseenGroupPosts(db, 'profile1', ['g1', 'g2']);
    expect(counts).toEqual({ g1: 3, g2: 1 });
  });

  it('returns zero for groups with no unseen posts', async () => {
    const db = rowDb([]);
    const counts = await countUnseenGroupPosts(db, 'profile1', ['g1', 'g2']);
    expect(counts).toEqual({ g1: 0, g2: 0 });
  });

  it('returns empty object for empty groupIds', async () => {
    const db = rowDb([]);
    const counts = await countUnseenGroupPosts(db, 'profile1', []);
    expect(counts).toEqual({});
  });

  it('does not exclude replies from the count', async () => {
    let captured = '';
    const db = {
      execute: async (query: unknown) => {
        captured = JSON.stringify(query);
        return { rows: [] } as ExecuteResult;
      },
    } as unknown as PgDb;
    await countUnseenGroupPosts(db, 'profile1', ['g1']);
    expect(captured).not.toContain('reply_to');
  });

  it('still excludes posts the profile has already seen', async () => {
    let captured = '';
    const db = {
      execute: async (query: unknown) => {
        captured = JSON.stringify(query);
        return { rows: [] } as ExecuteResult;
      },
    } as unknown as PgDb;
    await countUnseenGroupPosts(db, 'profile1', ['g1']);
    expect(captured).toContain('post_seen');
  });
});

describe('listUnseenGroupPostIds', () => {
  it('returns both top-level posts and replies', async () => {
    const db = rowDb([
      { post_id: 'post-1' },
      { post_id: 'reply-1' },
      { post_id: 'post-2' },
    ]);
    const ids = await listUnseenGroupPostIds(db, 'profile1', 'g1');
    expect(ids).toEqual(['post-1', 'reply-1', 'post-2']);
  });

  it('returns empty array when no unseen posts', async () => {
    const db = rowDb([]);
    const ids = await listUnseenGroupPostIds(db, 'profile1', 'g1');
    expect(ids).toEqual([]);
  });

  it('does not exclude replies from the listing', async () => {
    let captured = '';
    const db = {
      execute: async (query: unknown) => {
        captured = JSON.stringify(query);
        return { rows: [] } as ExecuteResult;
      },
    } as unknown as PgDb;
    await listUnseenGroupPostIds(db, 'profile1', 'g1');
    expect(captured).not.toContain('reply_to');
  });

  it('still excludes posts the profile has already seen', async () => {
    let captured = '';
    const db = {
      execute: async (query: unknown) => {
        captured = JSON.stringify(query);
        return { rows: [] } as ExecuteResult;
      },
    } as unknown as PgDb;
    await listUnseenGroupPostIds(db, 'profile1', 'g1');
    expect(captured).toContain('post_seen');
  });
});

describe('countUnseenDirectPosts', () => {
  it('recurses through the LATERAL/OFFSET 0 planner fragment', async () => {
    let captured = '';
    const db = {
      execute: async (query: unknown) => {
        captured = JSON.stringify(query);
        return { rows: [] } as ExecuteResult;
      },
    } as unknown as PgDb;
    await countUnseenDirectPosts(db, 'profile1');
    // Structural lock (R5-style): the unseen walk must recurse through the
    // shared parentOfWalkNode fragment (LATERAL + OFFSET 0 index probe per
    // node). A future edit that re-inlines it as a plain `INNER JOIN
    // reply_to` would scan all of reply_to once per level and take minutes
    // on long threads — this catches that drift on this walk.
    expect(captured).toContain('CROSS JOIN LATERAL');
    expect(captured).toContain('OFFSET 0');
  });
});

describe('mergeOneToOneDirectCounts', () => {
  it('returns empty counts without querying', async () => {
    let executed = false;
    const db = {
      execute: async () => {
        executed = true;
        return { rows: [] } as ExecuteResult;
      },
    } as unknown as PgDb;
    const counts = await mergeOneToOneDirectCounts(db, 'profile1', {});
    expect(counts).toEqual({});
    expect(executed).toBe(false);
  });

  it("merges 1:1 counts into the pair's oldest root key", async () => {
    const db = rowDb([
      { root_id: 'r1', canonical_root_id: 'r1' },
      { root_id: 'r2', canonical_root_id: 'r1' },
    ]);
    const counts = await mergeOneToOneDirectCounts(db, 'profile1', {
      r1: 2,
      r2: 3,
      g1: 4,
    });
    expect(counts).toEqual({ r1: 5, g1: 4 });
  });

  it('keeps non-1:1 roots under their own key', async () => {
    const db = rowDb([]);
    const counts = await mergeOneToOneDirectCounts(db, 'profile1', {
      g1: 4,
      g2: 1,
    });
    expect(counts).toEqual({ g1: 4, g2: 1 });
  });

  it('resolves canonical roots via the participant pair condition', async () => {
    let captured = '';
    const db = {
      execute: async (query: unknown) => {
        captured = JSON.stringify(query);
        return { rows: [] } as ExecuteResult;
      },
    } as unknown as PgDb;
    await mergeOneToOneDirectCounts(db, 'profile1', { r1: 1 });
    // 1:1 = exactly two participants (creator ∪ audience), same as isOneToOneDm.
    // The HAVING fragment is one shared SQL fragment reused in both `counted`
    // and `pair_roots` — pin its presence in both so they cannot drift apart.
    expect(
      (captured.match(/HAVING count\(DISTINCT a\.to_id\)/g) ?? []).length,
    ).toBe(2);
    expect(captured).toContain('bool_or(a.to_id = p.creator_id)');
    // The canonical must match the inbox list: oldest root with a leaf
    // visible to the profile, not the oldest two-edge root in the database.
    expect(captured).toContain('visible_roots');
    expect(captured).toContain('min(root_id)');
    // Structural link: the pair candidates must be restricted to the
    // visible roots — `pair_roots` joins `visible_roots`, it does not just
    // re-scan all direct roots.
    expect(captured).toContain(
      'INNER JOIN visible_roots vr ON vr.root_id = p.id::text',
    );
    // Structural lock (R5-style): this second unseen walk must also
    // recurse through the shared parentOfWalkNode fragment (LATERAL +
    // OFFSET 0 index probe per node) — a future edit that re-inlines it
    // as a plain join would scan all of reply_to once per level on long
    // threads while the inbox walk keeps the planner hint.
    expect(captured).toContain('CROSS JOIN LATERAL');
    expect(captured).toContain('OFFSET 0');
  });
});

// Integration tests require a reachable PostgreSQL instance — the probe
// gates on connectivity only; a developer without a local database gets a
// graceful skip. Schema readiness is handled in the (postgres) block's
// beforeAll, which runs after this module-load-time probe.
const hasPostgres = await (async () => {
  const client = new pg.Client({ connectionString: pgConnectionString() });
  try {
    await client.connect();
    return true;
  } catch {
    return false;
  } finally {
    await client.end().catch(() => {});
  }
})();

const maybe = hasPostgres ? describe : describe.skip;
if (!hasPostgres) {
  console.warn(
    '[unseenCounts.test] Postgres unreachable — integration tests SKIPPED (DATABASE_URL=' +
      (process.env.DATABASE_URL ?? '(unset, default localhost:5432)') +
      ')',
  );
}

maybe('mergeOneToOneDirectCounts (postgres)', () => {
  // Same worker-database sharing rules as conversationQueries.test.ts: only
  // this file's own rows are cleaned up, and the fixture id range (>= 3000)
  // is disjoint from that file's (<= 2100).
  const poolId = Number(process.env.VITEST_POOL_ID ?? '0');
  const base = (Number.isFinite(poolId) ? poolId : 0)
    .toString(16)
    .padStart(4, '0');
  const fid = (n: number) =>
    `01970000-0000-7000-8000-${base}${n.toString(16).padStart(8, '0')}`;
  const alice = fid(3100);
  const bob = fid(3200);
  const carol = fid(3300);
  const eventRoot = fid(3400); // 3 participants, two audience edges
  const dmRoot = fid(3500); // genuine 1:1
  const carolEventRoot = fid(3600); // 3 participants; carol is the CREATOR
  const carolPairRoot = fid(3700); // genuine 1:1 (carol <-> alice)
  const dm2Root = fid(3800); // genuine 1:1 whose tail is invisible
  const dm2Reply = fid(3900);
  const postIds = [
    eventRoot,
    dmRoot,
    carolEventRoot,
    carolPairRoot,
    dm2Root,
    dm2Reply,
  ];
  const profileIds = [alice, bob, carol];

  const cleanup = async () => {
    const pool = pgPool();
    await pool.query('DELETE FROM reply_to WHERE from_id = ANY($1::text[])', [
      postIds,
    ]);
    await pool.query('DELETE FROM audience WHERE from_id = ANY($1::text[])', [
      postIds,
    ]);
    await pool.query(
      'DELETE FROM post_seen WHERE from_id = $1 AND to_id = ANY($2::text[])',
      [alice, postIds],
    );
    await pool.query('DELETE FROM posts WHERE id = ANY($1::uuid[])', [postIds]);
    await pool.query('DELETE FROM profiles WHERE id = ANY($1::uuid[])', [
      profileIds,
    ]);
    // Tripwire: a fixture edit that adds a post/profile without extending
    // the delete lists above would leak into the reused database.
    const prefix = `01970000-0000-7000-8000-${base}%`;
    const leftPosts = await pool.query(
      'SELECT count(*)::int AS n FROM posts WHERE id::text LIKE $1',
      [prefix],
    );
    expect(leftPosts.rows[0].n).toBe(0);
  };

  const seed = async (seenPosts: string[] = []) => {
    const pool = pgPool();
    await cleanup();
    const profile = async (profileId: string, handle: string) =>
      pool.query(
        `INSERT INTO profiles (id, handle, type, body, created_at, updated_at)
         VALUES ($1, $2, 'local', $3, now(), now())`,
        [profileId, handle, JSON.stringify({ handle, type: 'local' })],
      );
    await profile(alice, `unseen-alice-${base}`);
    await profile(bob, `unseen-bob-${base}`);
    await profile(carol, `unseen-carol-${base}`);

    const note = (postId: string, creatorId: string, content: string) =>
      pool.query(
        `INSERT INTO posts (id, type, visibility, creator_id, body,
                            created_at, updated_at, last_activity_at, published_at)
         VALUES ($1, 'note', 'direct', $2, $3, now(), now(), now(), now())`,
        [
          postId,
          creatorId,
          JSON.stringify({
            type: 'note',
            visibility: 'direct',
            creatorId,
            data: { type: 'note', content },
          }),
        ],
      );

    // carol opens a DM to alice+bob without herself in the audience — the
    // pre-#2374 two-recipient shape: two audience edges, three participants.
    await note(eventRoot, carol, 'event DM to both');
    // The same two-recipient shape from the other side: carol is the
    // CREATOR of the 3-participant root, alice is one of the two recipients.
    await note(carolEventRoot, carol, 'event DM to both (creator view)');
    await note(dmRoot, bob, 'bob opens the 1:1');
    await note(carolPairRoot, carol, 'carol opens the 1:1 with alice');
    await note(dm2Root, bob, 'bob opens the 1:1 with the invisible tail');
    // Search-results reply: contentless-to-others shape, empty audience.
    await note(dm2Reply, alice, '');

    const edge = (
      table: 'audience' | 'reply_to' | 'post_seen',
      fromId: string,
      toId: string,
    ) =>
      pool.query(
        `INSERT INTO ${table} (id, from_id, to_id, created_at, updated_at)
         VALUES (gen_random_uuid(), $1, $2, now(), now())`,
        [fromId, toId],
      );
    await edge('audience', eventRoot, alice);
    await edge('audience', eventRoot, bob);
    await edge('audience', carolEventRoot, alice);
    await edge('audience', carolEventRoot, bob);
    await edge('audience', dmRoot, bob);
    await edge('audience', dmRoot, alice);
    await edge('audience', carolPairRoot, carol);
    await edge('audience', carolPairRoot, alice);
    await edge('audience', dm2Root, bob);
    await edge('audience', dm2Root, alice);
    await edge('reply_to', dm2Reply, dm2Root);
    for (const postId of seenPosts) await edge('post_seen', alice, postId);
  };

  beforeAll(async () => {
    // The per-worker database (vitest.setup.ts) is fresh and unmigrated —
    // bring it up through the app's own init path before any raw SQL runs.
    await initPostgres();
  });

  afterAll(async () => {
    await cleanup();
    await closePostgres();
  });

  it('keeps a 3-participant root under its own key and merges the 1:1s under the visible pair root', async () => {
    await seed();
    const { db } = await allpeepDb();
    const merged = await mergeOneToOneDirectCounts(db, alice, {
      [eventRoot]: 1,
      [dmRoot]: 1,
      [dm2Root]: 1,
    });
    // eventRoot has two audience edges but three participants — it is NOT a
    // 1:1 (the list renders it standalone), so its count keeps its own key.
    // dmRoot is the only pair root with a leaf visible to alice (dm2Root's
    // tail is an empty-audience reply), so it is the canonical and receives
    // both 1:1 counts. The pre-fix code merged all three under eventRoot —
    // the badge landed on the 3-person conversation instead of the 1:1.
    expect(merged).toEqual({ [eventRoot]: 1, [dmRoot]: 2 });
  });

  it('end-to-end: the badge lands on the listed conversation, not the oldest two-edge root', async () => {
    await seed([dm2Root]);
    const { db } = await allpeepDb();
    const { direct } = await queryUnseenPostCounts(db, alice, []);
    // alice has read dm2Root. The list shows eventRoot and carolEventRoot
    // standalone (three participants each) and the two 1:1s under their own
    // visible roots — dmRoot and carolPairRoot (dm2Root's tail is an
    // empty-audience reply, so it contributes nothing). The merged counts
    // must be keyed exactly that way.
    expect(direct).toEqual({
      [eventRoot]: 1,
      [carolEventRoot]: 1,
      [dmRoot]: 1,
      [carolPairRoot]: 1,
    });
  });

  it('counts an unseen reply under its already seen root, but not own replies', async () => {
    await seed([eventRoot, carolEventRoot, dmRoot, carolPairRoot, dm2Root]);
    const pool = pgPool();
    const { db } = await allpeepDb();
    await pool.query(
      `INSERT INTO audience (id, from_id, to_id, created_at, updated_at)
       VALUES (gen_random_uuid(), $1, $2, now(), now())`,
      [dm2Reply, alice],
    );
    // dm2Reply is alice's own message.
    expect(await countUnseenDirectPosts(db, alice)).toEqual({});
    await pool.query('UPDATE posts SET creator_id = $1 WHERE id = $2', [
      bob,
      dm2Reply,
    ]);
    expect(await countUnseenDirectPosts(db, alice)).toEqual({ [dm2Root]: 1 });
  });

  it('a seen 3-participant root leaves the 1:1 badge on its own listed entry', async () => {
    await seed([eventRoot, dm2Root]);
    const { db } = await allpeepDb();
    const { direct } = await queryUnseenPostCounts(db, alice, []);
    expect(direct).toEqual({
      [carolEventRoot]: 1,
      [dmRoot]: 1,
      [carolPairRoot]: 1,
    });
  });

  it('pair key works from both sides: creator of the 3-participant root and creator of the 1:1', async () => {
    await seed();
    const { db } = await allpeepDb();
    // Carol's view of the same fixture: she created carolEventRoot (two
    // audience edges, three participants) — it must keep its own key from
    // the creator side too, never merging into the {alice,bob} pair or
    // being folded under it. The 1:1 she created (carolPairRoot, sender
    // included in the audience) keeps its own pair key {alice,carol}.
    const carolView = await mergeOneToOneDirectCounts(db, carol, {
      [carolEventRoot]: 1,
      [carolPairRoot]: 1,
    });
    expect(carolView).toEqual({ [carolEventRoot]: 1, [carolPairRoot]: 1 });
    // Same root from the recipient side: alice resolves the identical
    // pair/canonical for carolPairRoot, so both participants badge the
    // same listed entry.
    const aliceView = await mergeOneToOneDirectCounts(db, alice, {
      [carolPairRoot]: 1,
    });
    expect(aliceView).toEqual({ [carolPairRoot]: 1 });
  });
});
