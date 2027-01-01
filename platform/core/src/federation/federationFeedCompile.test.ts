import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { empty } from '../db';
import {
  closePostgres,
  initPostgres,
  pgConnectionString,
  pgPool,
} from '../db/pg/client';
import { compileFederatedFeed } from './federationFeedCompile';
import {
  listFederatedCommunityDomains,
  readFederatedFeedPage,
} from './feedCache';

// Integration tests require a real PostgreSQL instance.
// The CI `test-unit` job provides postgres:16-alpine + redis and a DATABASE_URL
// (.forgejo/workflows/build.yaml), so these suites run for real there; the
// graceful skip only covers bare-container CI jobs (lint, commit-check, …)
// and local runs without a database.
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

/**
 * Seed a federated author on a remote instance, a local author, and a handful
 * of posts. Post data mirrors the ingest path: remote notes carry `uri`-shaped
 * ids, `body.content` holds the note text, and `in_reply_to_uri` links replies.
 */
const seed = async () => {
  const pool = pgPool();
  const T = '2026-07-01T00:00:00.000Z';

  const fedRes = await pool.query(
    `INSERT INTO profiles (id, handle, type, activity_pub_domain, body, uri, created_at, updated_at)
     VALUES (gen_random_uuid(), 'remote-bob', 'federated', 'social.example', '{}', 'https://social.example/users/bob', $1, $1)
     RETURNING id`,
    [T],
  );
  const fedId = fedRes.rows[0].id;

  // Give the federated author a display name in the body jsonb (the mapping
  // layer stores it there; the compiler snapshots it into the cache row).
  await pool.query(`UPDATE profiles SET body = $2 WHERE id = $1`, [
    fedId,
    JSON.stringify({ displayName: 'Remote Bob', handle: 'remote-bob' }),
  ]);

  const localRes = await pool.query(
    `INSERT INTO profiles (id, handle, type, created_at, updated_at)
     VALUES (gen_random_uuid(), 'local-ada', 'local', $1, $1)
     RETURNING id`,
    [T],
  );
  const localId = localRes.rows[0].id;

  const insertPost = async (
    creatorId: string,
    createdAt: string,
    extra: {
      visibility?: string;
      type?: string;
      deletedAt?: string;
      publishedAt?: string | null;
      body?: Record<string, unknown>;
      inReplyToUri?: string | null;
    } = {},
  ) => {
    const res = await pool.query(
      `INSERT INTO posts (id, type, visibility, creator_id, body, created_at, updated_at, deleted_at, published_at, in_reply_to_uri)
       VALUES (gen_random_uuid(), $2, $3, $1, $4, $5, $5, $6, $7, $8)
       RETURNING id`,
      [
        creatorId,
        extra.type ?? 'note',
        extra.visibility ?? 'public',
        JSON.stringify(extra.body ?? {}),
        createdAt,
        extra.deletedAt ?? null,
        extra.publishedAt === undefined ? createdAt : extra.publishedAt,
        extra.inReplyToUri ?? null,
      ],
    );
    return res.rows[0].id as string;
  };

  // Remote public notes — the feed content.
  const noteA = await insertPost(fedId, '2026-08-03T06:00:00.000Z', {
    body: { content: 'hello from social.example' },
  });
  const noteB = await insertPost(fedId, '2026-08-03T07:00:00.000Z', {
    body: { content: 'second note' },
  });
  // A remote reply — kept in the cache (replies render in the feed timeline).
  const reply = await insertPost(fedId, '2026-08-03T08:00:00.000Z', {
    body: { content: 'a reply' },
    inReplyToUri: `https://social.example/ap/objects/${noteA}`,
  });

  // Visibility boundary at compile time (the plan's signed set): `unlisted` is
  // cached; `private` and `direct` are never compiled in.
  const unlistedNote = await insertPost(fedId, '2026-08-03T08:30:00.000Z', {
    visibility: 'unlisted',
    body: { content: 'unlisted note' },
  });
  const privateNote = await insertPost(fedId, '2026-08-03T08:40:00.000Z', {
    visibility: 'private',
    body: { content: 'private note' },
  });

  // Excluded: local-authored, non-note, deleted, draft, and non-public posts.
  await insertPost(localId, '2026-08-03T09:00:00.000Z', {
    body: { content: 'local note' },
  });
  await insertPost(fedId, '2026-08-03T09:05:00.000Z', {
    type: 'article',
    body: { content: 'article body' },
  });
  await insertPost(fedId, '2026-08-03T09:10:00.000Z', {
    deletedAt: '2026-08-03T10:00:00.000Z',
    body: { content: 'deleted note' },
  });
  await insertPost(fedId, '2026-08-03T09:15:00.000Z', {
    publishedAt: null,
    body: { content: 'draft note' },
  });
  const directNote = await insertPost(fedId, '2026-08-03T09:20:00.000Z', {
    visibility: 'direct',
    body: { content: 'direct note' },
  });

  return {
    fedId,
    localId,
    noteA,
    noteB,
    reply,
    unlistedNote,
    privateNote,
    directNote,
  };
};

maybe('federated feed compile', () => {
  beforeAll(async () => {
    // The per-worker database (vitest.setup.ts) is fresh and unmigrated —
    // bring it up through the app's own init path before any raw SQL runs.
    await initPostgres();
  });

  afterEach(async () => {
    await empty();
  });

  afterAll(async () => {
    await closePostgres();
  });

  it('compiles federated public notes into the cache, dedupes on re-run', async () => {
    const s = await seed();
    const result = await compileFederatedFeed();
    // Discovery: one remote instance from the seeded federated profile.
    expect(result.communities).toBe(1);
    // Every live, non-private remote note is compiled: the two public notes,
    // the public reply, and the unlisted note (4 total).
    expect(result.compiled).toBe(4);

    const pool = pgPool();
    const rows = (
      await pool.query(
        `SELECT post_id, author_id, author_handle, community_domain, display_name,
                post_data, visibility, created_at
         FROM federated_feed_cache
         ORDER BY created_at ASC, post_id ASC`,
      )
    ).rows as Array<{
      post_id: string;
      author_id: string;
      author_handle: string;
      community_domain: string;
      display_name: string;
      post_data: Record<string, unknown>;
      visibility: string;
      created_at: string;
    }>;

    // Exactly the four live non-private remote notes: the local note, the
    // article, the deleted note, the draft, the private note and the direct
    // post are all excluded.
    expect(rows.map((r) => r.post_id).sort()).toEqual(
      [s.noteA, s.noteB, s.reply, s.unlistedNote].sort(),
    );
    const first = rows.find((r) => r.post_id === s.noteA)!;
    expect(first.author_id).toBe(s.fedId);
    expect(first.author_handle).toBe('remote-bob');
    expect(first.community_domain).toBe('social.example');
    expect(first.display_name).toBe('Remote Bob');
    expect(first.post_data).toEqual({
      content: 'hello from social.example',
      inReplyToUri: null,
    });
    expect(first.visibility).toBe('public');

    // Re-running the compile pass is idempotent: same rows, no duplicates.
    await compileFederatedFeed();
    const count = (
      await pool.query(`SELECT count(*)::int AS n FROM federated_feed_cache`)
    ).rows[0].n;
    expect(count).toBe(4);
  });

  it('compiles only public and unlisted notes, never private or direct', async () => {
    const s = await seed();
    await compileFederatedFeed();

    const pool = pgPool();
    const rows = (
      await pool.query(`SELECT post_id, visibility FROM federated_feed_cache`)
    ).rows as Array<{ post_id: string; visibility: string }>;

    // The visibility boundary, compile-time: public + unlisted in, and the
    // private + direct remote notes are absent — they never reach the cache.
    expect(
      rows.filter((r) => r.post_id === s.privateNote).map((r) => r.visibility),
    ).toEqual([]);
    expect(
      rows.filter((r) => r.post_id === s.directNote).map((r) => r.visibility),
    ).toEqual([]);
    expect(rows.map((r) => r.visibility).sort()).toEqual(
      ['public', 'public', 'public', 'unlisted'].sort(),
    );
  });

  it('discovers community domains from federated profiles', async () => {
    await seed();
    const domains = await listFederatedCommunityDomains();
    expect(domains).toEqual(['social.example']);
  });

  it('reads pages newest-first with a working cursor', async () => {
    const s = await seed();
    await compileFederatedFeed();

    const page1 = await readFederatedFeedPage({ limit: 2 });
    expect(page1.entries.map((e) => e.postId)).toEqual([
      s.unlistedNote,
      s.reply,
    ]);
    expect(page1.nextCursor).not.toBeNull();

    const page2 = await readFederatedFeedPage({
      cursor: page1.nextCursor,
      limit: 2,
    });
    expect(page2.entries.map((e) => e.postId)).toEqual([s.noteB, s.noteA]);
    expect(page2.nextCursor).toBeNull();
  });

  it('drops tombstoned posts from the cache on the next pass', async () => {
    const s = await seed();
    await compileFederatedFeed();

    const pool = pgPool();
    await pool.query(`UPDATE posts SET deleted_at = $2 WHERE id = $1`, [
      s.noteA,
      '2026-08-03T12:00:00.000Z',
    ]);
    await compileFederatedFeed();

    const rows = (await pool.query(`SELECT post_id FROM federated_feed_cache`))
      .rows as Array<{ post_id: string }>;
    expect(rows.map((r) => r.post_id).sort()).toEqual(
      [s.noteB, s.reply, s.unlistedNote].sort(),
    );
  });

  it('keeps posts younger than the 30-day retention window', async () => {
    await seed();
    await compileFederatedFeed();
    const count = (
      await pgPool().query(
        `SELECT count(*)::int AS n FROM federated_feed_cache`,
      )
    ).rows[0].n;
    expect(count).toBe(4);
  });
});
