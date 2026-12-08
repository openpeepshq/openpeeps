import { beforeEach, describe, expect, it } from 'vitest';
import type { PostWithMeta } from '@openpeepshq/common/types';
import { empty } from '../db';
import { pgPool } from '../db/pg/client';
import { generateAtprotoKeyPair } from './identity';
import { rkeyFromPostId } from './records';
import {
  describeRepo,
  getLatestCommit,
  getRecord,
  listRecords,
  listRepos,
  projectPublicNote,
} from './repos';

// Default handleDomain (localhost) — the real config default, not a mock.
// `isPublicHandleDomain('localhost')` is false, so `describeRepo`'s
// warmHandleWellKnown is a no-op and the suite never issues a network call.
const DOMAIN = 'localhost';
const DID = `did:web:${DOMAIN}:atproto:users:alice`;
const AT_HANDLE = `alice.${DOMAIN}`;
const POST_COLLECTION = 'app.bsky.feed.post';
const POST_ID = '01970000-0000-7000-8000-000000000002';
const OTHER_POST_ID = '01970000-0000-7000-8000-000000000003';

const postRow = (
  id: string,
  visibility: 'public' | 'group' | 'direct',
  profileId: string,
  content: string,
  createdAt: string,
) => ({
  id,
  type: 'note',
  visibility,
  creatorId: profileId,
  data: { content },
  createdAt,
  updatedAt: createdAt,
  publishedAt: createdAt,
});

/**
 * Seed a local profile carrying an AT identity (real secp256k1 key, so the
 * projection's signed CAR build succeeds) plus published posts.
 *
 * `projectPublicNote` gates on the post itself (`type`, `visibility`,
 * `deletedAt`) and on the creator row it loads by `creatorId`, so the stub
 * must match `PostWithMeta` on those fields — the earlier `{ id, data }`
 * stub was rejected by `isProjectablePublicNote` and never reached the DB.
 * Every public post gets a projection gate in the seeder: if the projection
 * ever stops writing, the setup fails instead of leaving the read assertions
 * to pass vacuously against an empty table.
 */
const seedIdentityAndPosts = async (
  posts: {
    id: string;
    visibility: 'public' | 'group' | 'direct';
    content?: string;
  }[],
) => {
  const pool = pgPool();
  const now = new Date().toISOString();
  const profileId = '01970000-0000-7000-8000-000000000001';
  const keys = await generateAtprotoKeyPair();
  await pool.query(
    `INSERT INTO profiles (id, handle, type, did, at_handle, pds_endpoint, at_signing_public_key, at_signing_private_key, body, created_at, updated_at)
     VALUES ($1, 'alice', 'local', $2, $3, 'https://${DOMAIN}', $4, $5, '{}', $6, $6)`,
    [profileId, DID, AT_HANDLE, keys.publicKeyDid, keys.privateKey, now],
  );
  const projected: NonNullable<
    Awaited<ReturnType<typeof projectPublicNote>>
  >[] = [];
  // Each post gets a distinct `createdAt` (1 ms apart): the projected record
  // embeds `createdAt`, so two public notes with identical content and the
  // same timestamp hash to the *same* CID and the second `writeRecord` would
  // violate the (did, cid) unique constraint on at_records. Distinct
  // timestamps keep the CIDs distinct.
  for (let index = 0; index < posts.length; index++) {
    const { id, visibility, content = 'atproto read check' } = posts[index];
    const postNow = new Date(Date.parse(now) + index).toISOString();
    await pool.query(
      `INSERT INTO posts (id, type, visibility, creator_id, body, created_at, updated_at, last_activity_at)
       VALUES ($1, 'note', $2, $3, $4, $5, $5, $5)`,
      [id, visibility, profileId, JSON.stringify({ content }), postNow],
    );
    const written = await projectPublicNote(
      postRow(id, visibility, profileId, content, postNow) as PostWithMeta,
    );
    if (visibility === 'public') {
      // Setup gate: the public note must have projected — every later
      // assertion in this suite depends on the record existing.
      expect(written, `public note ${id} should project`).not.toBeNull();
      expect(written?.uri).toBe(
        `at://${DID}/${POST_COLLECTION}/${rkeyFromPostId(id)}`,
      );
      projected.push(
        written as NonNullable<Awaited<ReturnType<typeof projectPublicNote>>>,
      );
    }
  }
  return { projected };
};

describe('atproto repo reads', () => {
  beforeEach(async () => {
    await empty();
  });

  it('describeRepo lists collections with the at-handle', async () => {
    await seedIdentityAndPosts([{ id: POST_ID, visibility: 'public' }]);
    const described = await describeRepo('alice');
    expect(described).not.toBeNull();
    expect(described?.did).toBe(DID);
    // The route serves this object verbatim — pin the at-handle, not the
    // lookup string, so the server response is what the client expects.
    expect(described?.handle).toBe(AT_HANDLE);
    expect(described?.collections).toContain(POST_COLLECTION);
  });

  it('describeRepo returns null for an unknown handle', async () => {
    expect(await describeRepo('ghost')).toBeNull();
  });

  it('getRecord returns the projected record', async () => {
    await seedIdentityAndPosts([{ id: POST_ID, visibility: 'public' }]);
    const rkey = rkeyFromPostId(POST_ID);
    const record = await getRecord('alice', POST_COLLECTION, rkey);
    expect(record).not.toBeNull();
    expect(record?.uri).toBe(`at://${DID}/${POST_COLLECTION}/${rkey}`);
    expect(record?.cid).toMatch(/^bafy/);
    expect((record?.value as { $type: string }).$type).toBe(POST_COLLECTION);
  });

  it('getRecord distinguishes a non-public note from a projected one', async () => {
    // A public and a group note with the same author in one suite: the
    // group rkey must read null *while the public rkey reads the record*,
    // so this test cannot pass by the projection simply never running.
    const groupRkey = rkeyFromPostId(OTHER_POST_ID);
    const { projected } = await seedIdentityAndPosts([
      { id: POST_ID, visibility: 'public' },
      { id: OTHER_POST_ID, visibility: 'group', content: 'private note' },
    ]);
    expect(projected).toHaveLength(1);
    expect(await getRecord('alice', POST_COLLECTION, groupRkey)).toBeNull();
    const publicRecord = await getRecord(
      'alice',
      POST_COLLECTION,
      rkeyFromPostId(POST_ID),
    );
    expect(publicRecord?.value).toMatchObject({
      $type: POST_COLLECTION,
      text: 'atproto read check',
    });
  });

  it('listRecords paginates with a cursor', async () => {
    await seedIdentityAndPosts([
      { id: POST_ID, visibility: 'public' },
      { id: OTHER_POST_ID, visibility: 'public' },
    ]);

    const first = await listRecords('alice', POST_COLLECTION, 1);
    expect(first.records).toHaveLength(1);
    expect(first.cursor).toBeTruthy();

    const second = await listRecords('alice', POST_COLLECTION, 1, first.cursor);
    expect(second.records).toHaveLength(1);
    const uris = [...first.records, ...second.records].map((r) => r.uri);
    expect(new Set(uris).size).toBe(2);
    // Cursor is the last rkey: a page past the end is empty with no cursor.
    const exhausted = await listRecords(
      'alice',
      POST_COLLECTION,
      1,
      second.cursor,
    );
    expect(exhausted.records).toHaveLength(0);
    expect(exhausted.cursor).toBeUndefined();
  });

  it('listRepos maps commitCid to head against the SQL', async () => {
    // Two commits for the same DID: the row shape must carry one of that
    // DID's real commitCids as `head` (the plan's `commitCid -> head`
    // intent, enforced against the real at_repo_commits rows, not a canned
    // core response).
    await seedIdentityAndPosts([
      { id: POST_ID, visibility: 'public' },
      { id: OTHER_POST_ID, visibility: 'public' },
    ]);
    const pool = pgPool();
    const [commit1] = (
      await pool.query<{ rev: string; commit_cid: string }>(
        `SELECT rev, commit_cid FROM at_repo_commits WHERE did = $1 ORDER BY created_at ASC LIMIT 1`,
        [DID],
      )
    ).rows;
    const [commit2] = (
      await pool.query<{ rev: string; commit_cid: string }>(
        `SELECT rev, commit_cid FROM at_repo_commits WHERE did = $1 ORDER BY created_at DESC LIMIT 1`,
        [DID],
      )
    ).rows;
    expect(commit2.commit_cid).not.toBe(commit1.commit_cid);

    const listed = await listRepos(50);
    // One DID in the table: exactly one row, deduped from its commits.
    expect(listed.repos).toHaveLength(1);
    const row = listed.repos[0];
    expect(row.did).toBe(DID);
    const match = [commit1, commit2].find((r) => r.commit_cid === row.head);
    expect(match).toBeTruthy();
    expect(row.head).toBe(match?.commit_cid);
    expect(row.rev).toBe(match?.rev);
    expect(listed.cursor).toBe(DID);

    // Cursor pagination: only DIDs strictly after the cursor are returned.
    const after = await listRepos(50, DID);
    expect(after.repos).toEqual([]);
    expect(after.cursor).toBeUndefined();
  });

  it('getLatestCommit returns cid and rev', async () => {
    await seedIdentityAndPosts([{ id: POST_ID, visibility: 'public' }]);
    const commit = await getLatestCommit(DID);
    expect(commit).not.toBeNull();
    expect(commit?.cid).toMatch(/^bafy/);
    expect(commit?.rev).toBeTruthy();

    const pool = pgPool();
    const [row] = (
      await pool.query<{ rev: string }>(
        `SELECT rev FROM at_repo_commits WHERE did = $1 ORDER BY created_at DESC LIMIT 1`,
        [DID],
      )
    ).rows;
    expect(row?.rev).toBe(commit?.rev);
  });

  it('getLatestCommit returns null for an unknown DID', async () => {
    expect(
      await getLatestCommit(`did:web:${DOMAIN}:atproto:users:ghost`),
    ).toBeNull();
  });
});
