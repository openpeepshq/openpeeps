import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import pg from 'pg';
import {
  closePostgres,
  initPostgres,
  pgConnectionString,
  pgPool,
} from '../db/pg/client';
import { clearProfileCache } from '../profiles/cache';
import { ingestCommitOps, ingestFollow, ingestLike } from './ingest';

// Review round-19 item 6: an integration-style test for the ingest pipeline
// (real ingestCommitOps / ingestLike / ingestFollow -> real domain mutations
// -> real Postgres). The unit suite mocks the pg client and the mutations, so
// contract drift between the ingest tracking rows and the domain tables is
// invisible there; this file pins the real rows.
//
// The ingest GUARD (peers.ts) is mocked: it performs DID-document network
// resolution, and its allowlist lives in admin config (inert here:
// atproto.active defaults to false). Everything else — the block-pair gates,
// the upsert resolution, the createPost/follow/reactToPost mutations, the
// tracking rows — is the real code.
const PDS = 'https://peer.example';
const DID = 'did:plc:itestremote';
const POST_URI = `at://${DID}/app.bsky.feed.post/rit1`;

vi.mock('./peers', () => ({
  hostnameOf: (value: string) => {
    try {
      return new URL(value).hostname;
    } catch {
      return null;
    }
  },
  pdsHostAllowed: async () => true,
  canIngestFrom: async () => ({ allowed: true }),
  resolveDidDocument: async () => ({
    service: [{ id: '#atproto_pds', serviceEndpoint: PDS }],
  }),
}));

// Integration tests require a reachable PostgreSQL instance — the probe
// gates on connectivity only (CI's test-unit job provides the postgres
// service; a developer without a local database gets a graceful skip).
// To run them locally without setting DATABASE_URL by hand:
//   sh scripts/test-atproto-integration.sh
// (starts a throwaway postgres:16-alpine container, matching CI) or
//   pnpm --filter @openpeepshq/core run test:integration
// against an existing DATABASE_URL.
const hasPostgres = await (async () => {
  const client = new pg.Client({
    connectionString: pgConnectionString(),
    connect_timeout: 2,
  });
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
    '[ingest.integration.test] Postgres unreachable — integration tests SKIPPED (DATABASE_URL=' +
      (process.env.DATABASE_URL ??
        '(unset, default postgresql://openpeeps:openpeeps@localhost:5432/openpeeps)') +
      '). To run these, point DATABASE_URL at a reachable database, e.g. ' +
      'DATABASE_URL=postgresql://user:pass@host:5432/db pnpm --filter @openpeepshq/core exec vitest run src/atproto/ingest.integration.test.ts',
  );
}

// Ids derived from the vitest worker index: every worker already gets its
// own database (vitest.setup.ts), so the disjoint ids matter only for
// off-vitest / manually-shared runs, where two workers with the same base
// would collide on the seeded rows.
const poolId = Number(process.env.VITEST_POOL_ID ?? '0');
const base = (Number.isFinite(poolId) ? poolId : 0)
  .toString(16)
  .padStart(4, '0');
const fid = (n: number) =>
  `01970000-0000-7122-8000-${base}${n.toString(16).padStart(8, '0')}`;
const ALICE_ID = fid(100);
const BOB_ID = fid(200);
const REMOTE_ID = fid(300);
const POST_ID = fid(400);

maybe('ingest pipeline (postgres)', () => {
  beforeAll(async () => {
    await initPostgres();
    await seed();
  });

  afterAll(async () => {
    const pool = pgPool();
    await pool.query(`DELETE FROM at_records WHERE did = $1`, [DID]);
    await pool.query(`DELETE FROM posts WHERE id = $1`, [POST_ID]);
    // Test 3's real createPost owns a post by the remote profile (the seeded
    // post is owned by alice); remove it so the profile delete below and
    // any sibling worker-DB tests see no residue.
    await pool.query(`DELETE FROM posts WHERE creator_id = $1`, [REMOTE_ID]);
    await pool.query(`DELETE FROM profiles WHERE id IN ($1,$2,$3)`, [
      ALICE_ID,
      BOB_ID,
      REMOTE_ID,
    ]);
    await pool.query(`DELETE FROM blocks WHERE from_id = $1 OR to_id = $1`, [
      REMOTE_ID,
    ]);
    await pool.query(`DELETE FROM follows WHERE from_id = $1 OR to_id = $1`, [
      REMOTE_ID,
    ]);
    await pool.query(`DELETE FROM entries WHERE from_id = $1`, [REMOTE_ID]);
    await closePostgres();
  });

  const seed = async () => {
    const pool = pgPool();
    const now = new Date().toISOString();
    await pool.query(
      `INSERT INTO profiles (id, handle, type, did, pds_endpoint, body, created_at, updated_at)
       VALUES ($1, 'alice-it', 'local', 'did:web:community.example:atproto:users:alice-it', NULL, '{}', $2, $2)`,
      [ALICE_ID, now],
    );
    await pool.query(
      `INSERT INTO profiles (id, handle, type, did, pds_endpoint, body, created_at, updated_at)
       VALUES ($1, 'bob-it', 'local', 'did:web:community.example:atproto:users:bob-it', NULL, '{}', $2, $2)`,
      [BOB_ID, now],
    );
    await pool.query(
      `INSERT INTO profiles (id, handle, type, did, pds_endpoint, body, created_at, updated_at)
       VALUES ($1, 'remote-it', 'federated', $2, $3, '{}', $4, $4)`,
      [REMOTE_ID, DID, PDS, now],
    );
    await pool.query(
      `INSERT INTO posts (id, type, visibility, creator_id, at_uri, published_at, body, created_at, updated_at)
       VALUES ($1, 'note', 'public', $2, $3, $4, '{}', $4, $4)`,
      [POST_ID, ALICE_ID, POST_URI, now],
    );
    // The remote actor blocks alice + bob: both gates reject before any
    // mutation runs, so no rows exist to clean up yet.
    // The blocks table has a NOT NULL uuid id with no default, so the seed
    // must supply it. The ids are computed in JS (uuidv7-shaped) and passed
    // as parameters — `fid()` is a JS helper, not a SQL function.
    await pool.query(
      `INSERT INTO blocks (id, from_id, to_id, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $4), ($5, $2, $6, $4, $4)`,
      [fid(410), REMOTE_ID, ALICE_ID, now, fid(411), BOB_ID],
    );
  };

  it('rejects an ingested like when the actor blocks the post creator, then applies it once unblocked', async () => {
    const pool = pgPool();

    // Blocked pair: the gate rejects before reactToPost runs, so there is no
    // reaction entry and no tracking row.
    const rejected = await ingestLike({
      actor: { did: DID, handle: 'remote-it', pdsEndpoint: PDS },
      subjectUri: POST_URI,
      likeRkey: 'ritlike1',
    });
    expect(rejected).toBeNull();
    expect(
      (
        await pool.query(
          `SELECT count(*)::int AS n FROM at_records WHERE did = $1`,
          [DID],
        )
      ).rows[0].n,
    ).toBe(0);

    // Unblock: the same op now applies through the real reactToPost and
    // leaves an ingested tracking row pointing at the post. The production
    // unblock (unblockProfile) deletes the block row AND clears both
    // profiles' cache, because getProfile memoizes blockingIds via
    // profilesCache. This raw-SQL delete bypasses that invalidation, so the
    // actor would re-read a stale blockingIds=[alice,bob] and the gate would
    // still reject — clear the cache to mirror the real flow.
    await pool.query(`DELETE FROM blocks WHERE from_id = $1 AND to_id = $2`, [
      REMOTE_ID,
      ALICE_ID,
    ]);
    await clearProfileCache({ id: REMOTE_ID, handle: 'remote-it' });
    await clearProfileCache({ id: ALICE_ID, handle: 'alice-it' });
    const applied = await ingestLike({
      actor: { did: DID, handle: 'remote-it', pdsEndpoint: PDS },
      subjectUri: POST_URI,
      likeRkey: 'ritlike1',
    });
    expect(applied).toBe(POST_ID);
    const row = (
      await pool.query(
        `SELECT source, post_id, collection FROM at_records WHERE did = $1 AND rkey = 'ritlike1'`,
        [DID],
      )
    ).rows[0];
    expect(row).toMatchObject({
      source: 'ingested',
      post_id: POST_ID,
      collection: 'app.bsky.feed.like',
    });
  });

  it('rejects an ingested follow of a blocked profile (no follows edge)', async () => {
    const pool = pgPool();
    const result = await ingestFollow({
      actorDid: DID,
      subjectDid: 'did:web:community.example:atproto:users:bob-it',
      actor: { did: DID, handle: 'remote-it', pdsEndpoint: PDS },
      followRkey: 'ritfollow1',
    });
    expect(result).toBeNull();
    expect(
      (
        await pool.query(
          `SELECT count(*)::int AS n FROM follows WHERE from_id = $1`,
          [REMOTE_ID],
        )
      ).rows[0].n,
    ).toBe(0);
    expect(
      (
        await pool.query(
          `SELECT count(*)::int AS n FROM at_records WHERE did = $1 AND rkey = 'ritfollow1'`,
          [DID],
        )
      ).rows[0].n,
    ).toBe(0);
  });

  it('applies an ingested feed post: post row stamped with atUri/cid, no local projection', async () => {
    const pool = pgPool();
    const ingested = await ingestCommitOps({
      did: DID,
      pdsEndpoint: PDS,
      handle: 'remote-it',
      ops: [
        {
          action: 'create',
          path: 'app.bsky.feed.post/ritpost1',
          cid: 'bafy-rit-1',
          record: {
            $type: 'app.bsky.feed.post',
            text: 'ingested integration note',
            createdAt: '2026-01-01T00:00:00.000Z',
          },
        },
      ],
    });
    const uri = `at://${DID}/app.bsky.feed.post/ritpost1`;
    expect(ingested).toEqual([uri]);

    // The real createPost ran: a public note owned by the remote profile,
    // stamped with the AT uri + CID. postsSplit stores the note object
    // itself in the body column (body = { type, content }), so the text is
    // at body->>'content'.
    const post = (
      await pool.query(
        `SELECT creator_id, visibility, at_uri, cid, body->>'content' AS text
         FROM posts WHERE at_uri = $1`,
        [uri],
      )
    ).rows[0];
    expect(post).toMatchObject({
      creator_id: REMOTE_ID,
      visibility: 'public',
      at_uri: uri,
      cid: 'bafy-rit-1',
      text: 'ingested integration note',
    });

    // Contract lock: remote actors are never projected into a local AT
    // identity — the projection listeners only fire for LOCAL creators, so
    // no at_repo_commits / at_records row exists for the remote DID's post
    // (a regression that "fixed" this by projecting remote DIDs would
    // double-write their repo).
    expect(
      (
        await pool.query(
          `SELECT count(*)::int AS n FROM at_repo_commits WHERE did = $1`,
          [DID],
        )
      ).rows[0].n,
    ).toBe(0);
  });
});
