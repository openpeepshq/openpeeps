import { promisify } from 'node:util';
import type { Server } from 'node:http';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';

vi.mock('@openpeepshq/core/atproto', () => ({
  ATPROTO_ACCESS_SCOPE: 'com.atproto.access',
  verifyAtprotoAccess: vi.fn(),
  projectPublicNote: vi.fn(),
  projectFollow: vi.fn(),
  projectLike: vi.fn(),
  deleteProjectedRecord: vi.fn(),
  findPostIdByAtUri: vi.fn(),
  findProfileByDid: vi.fn(),
  getRecord: vi.fn(),
  storeBlob: vi.fn(),
}));

vi.mock('@openpeepshq/core/profiles', () => ({
  findProfile: vi.fn(),
  follow: vi.fn(),
  updateProfile: vi.fn(),
}));

vi.mock('@openpeepshq/core/posts', () => ({
  createPost: vi.fn(),
  updatePost: vi.fn(),
  deletePost: vi.fn(),
  findPost: vi.fn(),
  reactToPost: vi.fn(),
}));

vi.mock('@openpeepshq/core/config', () => ({
  config: vi.fn(),
}));

import { config } from '@openpeepshq/core/config';
import { findProfile, follow } from '@openpeepshq/core/profiles';
import {
  createPost,
  updatePost,
  deletePost,
  findPost,
  reactToPost,
} from '@openpeepshq/core/posts';
import {
  projectPublicNote,
  projectFollow,
  projectLike,
  deleteProjectedRecord,
  findPostIdByAtUri,
  findProfileByDid,
  getRecord,
  storeBlob,
  verifyAtprotoAccess,
} from '@openpeepshq/core/atproto';
import { atprotoXrpcRouter } from './xrpc';

const DID = 'did:web:community.example:atproto:users:alice';
const PROFILE_ID = 'p1';
const PUBLIC_ROLE = {
  id: 'r',
  key: 'member',
  capabilities: { add: ['core-posts-create-note-public'], remove: [] },
} as never;

const mockConfig = vi.mocked(config);
const mockFindProfile = vi.mocked(findProfile);
const mockCreatePost = vi.mocked(createPost);
const mockUpdatePost = vi.mocked(updatePost);
const mockDeletePost = vi.mocked(deletePost);
const mockFindPost = vi.mocked(findPost);
const mockReactToPost = vi.mocked(reactToPost);
const mockProjectNote = vi.mocked(projectPublicNote);
const mockProjectFollow = vi.mocked(projectFollow);
const mockProjectLike = vi.mocked(projectLike);
const mockDeleteProjected = vi.mocked(deleteProjectedRecord);
const mockFindPostId = vi.mocked(findPostIdByAtUri);
const mockFindProfileByDid = vi.mocked(findProfileByDid);
const mockGetRecord = vi.mocked(getRecord);
const mockStoreBlob = vi.mocked(storeBlob);

const closeServer = (server: Server) => {
  server.closeAllConnections?.();
  return promisify(server.close.bind(server))();
};

const app = () => {
  const a = express();
  a.use(express.json());
  a.use('/xrpc', atprotoXrpcRouter());
  return a;
};

const fetchOn = async (init: {
  method?: string;
  path: string;
  body?: string;
  headers?: Record<string, string>;
  raw?: Uint8Array;
}) => {
  const server = app().listen(0);
  const address = server.address();
  if (!address || typeof address === 'string') {
    server.close();
    throw new Error('no port');
  }
  try {
    const headers: Record<string, string> = {
      authorization: `Bearer ${DID}`,
      ...init.headers,
    };
    const fetchBody =
      (init.raw as unknown as BodyInit | undefined) ??
      (init.body != null ? init.body : undefined);
    const response = await fetch(
      `http://127.0.0.1:${address.port}${init.path}`,
      {
        method: init.method,
        body: fetchBody,
        headers,
      },
    );
    const body = await response.json().catch(() => null);
    return {
      status: response.status,
      body,
    };
  } finally {
    await closeServer(server);
  }
};

describe('atproto write surface (plan defects)', () => {
  beforeEach(() => {
    // resetAllMocks (not clearAllMocks) so mockResolvedValue/mockImplementation
    // set by an earlier test cannot leak into this one.
    vi.resetAllMocks();
    mockConfig.mockResolvedValue({
      atproto: {
        handleDomain: 'community.example',
        maxBlobBytes: 64,
        allowedBlobMimeTypes: ['image/png'],
        oauthClients: [],
      },
    } as never);
    // requireAtprotoSession (the real `./auth`) resolves the session claims
    // from the mocked access-token verifier.
    vi.mocked(verifyAtprotoAccess).mockResolvedValue({
      did: DID,
      profileId: PROFILE_ID,
      scope: 'com.atproto.access',
    } as never);
    mockFindProfile.mockResolvedValue({
      id: PROFILE_ID,
      roles: [PUBLIC_ROLE],
    } as never);
  });

  it('createRecord of a post returns a real uri and cid', async () => {
    mockCreatePost.mockResolvedValue({ id: 'post-1' } as never);
    mockProjectNote.mockResolvedValue({
      uri: `at://${DID}/app.bsky.feed.post/rk1`,
      cid: 'bafkreigeneric',
      rev: 'r1',
    });
    const res = await fetchOn({
      method: 'POST',
      path: '/xrpc/com.atproto.repo.createRecord',
      body: JSON.stringify({
        repo: DID,
        collection: 'app.bsky.feed.post',
        record: { $type: 'app.bsky.feed.post', text: 'write check' },
      }),
      headers: { 'content-type': 'application/json' },
    });
    const r = res.body as { uri?: string; cid?: string };
    expect(res.status).toBe(200);
    expect(r.uri).toBe(`at://${DID}/app.bsky.feed.post/rk1`);
    expect(typeof r.cid).toBe('string');
    expect(r.cid!.length).toBeGreaterThan(0);
  });

  it('createRecord without the capability returns 400', async () => {
    mockFindProfile.mockResolvedValue({ id: PROFILE_ID, roles: [] } as never);
    const res = await fetchOn({
      method: 'POST',
      path: '/xrpc/com.atproto.repo.createRecord',
      body: JSON.stringify({
        repo: DID,
        collection: 'app.bsky.feed.post',
        record: { $type: 'app.bsky.feed.post', text: 'x' },
      }),
      headers: { 'content-type': 'application/json' },
    });
    expect(res.status).toBe(400);
    expect((res.body as { message?: string }).message).toContain(
      'core-posts-create-note-public',
    );
  });

  it('createRecord of a group or direct note is impossible (no visibility field accepted)', async () => {
    mockCreatePost.mockResolvedValue({ id: 'post-g' } as never);
    mockProjectNote.mockResolvedValue({
      uri: `at://${DID}/app.bsky.feed.post/rkg`,
      cid: 'bafkgroup',
      rev: 'r1',
    });
    const res = await fetchOn({
      method: 'POST',
      path: '/xrpc/com.atproto.repo.createRecord',
      body: JSON.stringify({
        repo: DID,
        collection: 'app.bsky.feed.post',
        record: { $type: 'app.bsky.feed.post', text: 'group note' },
      }),
      headers: { 'content-type': 'application/json' },
    });
    expect(res.status).toBe(200);
    // The helper is the only write path for posts: it constructs the
    // visibility itself (always public) and never reads one from the
    // record, so a client cannot reach group/direct through it.
    expect(mockCreatePost).toHaveBeenCalledWith(
      expect.objectContaining({ content: 'group note' }),
      expect.anything(),
      expect.objectContaining({ visibility: 'public' }),
      expect.anything(),
    );
    const recordArg = mockCreatePost.mock.calls[0]?.[0] as Record<
      string,
      unknown
    >;
    expect('visibility' in recordArg).toBe(false);
  });

  it('putRecord replaces the record at the same rkey (one record, cid changes, rev advances)', async () => {
    let rev = 1;
    const existing = {
      uri: `at://${DID}/app.bsky.feed.post/rku`,
      cid: 'bafkrev1',
      value: { $type: 'app.bsky.feed.post', text: 'original' },
    };
    mockGetRecord.mockResolvedValue(existing);
    mockFindPostId.mockResolvedValue('post-u');
    const updatedPost = {
      id: 'post-u',
      creatorId: PROFILE_ID,
      data: { type: 'note', content: 'replaced' },
    } as never;
    mockFindPost.mockResolvedValue(updatedPost);
    mockUpdatePost.mockResolvedValue(updatedPost);
    mockProjectNote.mockImplementation(async () => ({
      uri: existing.uri,
      cid: `bafkrev${++rev}`,
      rev: `rev-${rev}`,
    }));

    const res = await fetchOn({
      method: 'POST',
      path: '/xrpc/com.atproto.repo.putRecord',
      body: JSON.stringify({
        repo: DID,
        collection: 'app.bsky.feed.post',
        rkey: 'rku',
        record: { $type: 'app.bsky.feed.post', text: 'replaced' },
      }),
      headers: { 'content-type': 'application/json' },
    });
    expect(res.status).toBe(200);
    // Same rkey/uri, new cid (the record was replaced, not appended).
    expect(res.body?.uri).toBe(existing.uri);
    expect(res.body?.cid).not.toBe(existing.cid);
    expect(res.body?.cid).toBe('bafkrev2');
    // Replace semantics: no second post was created.
    expect(mockCreatePost).not.toHaveBeenCalled();
    expect(mockUpdatePost).toHaveBeenCalledOnce();
  });

  it('putRecord returns 501 when replace is not implemented (follow)', async () => {
    const res = await fetchOn({
      method: 'POST',
      path: '/xrpc/com.atproto.repo.putRecord',
      body: JSON.stringify({
        repo: DID,
        collection: 'app.bsky.graph.follow',
        rkey: 'rkf',
        record: { $type: 'app.bsky.graph.follow', subject: DID },
      }),
      headers: { 'content-type': 'application/json' },
    });
    expect(res.status).toBe(501);
    expect(res.body).toMatchObject({ error: 'MethodNotImplemented' });
  });

  it('deleteRecord removes the record and the projection', async () => {
    mockFindPostId.mockResolvedValue('post-d');
    const post = { id: 'post-d', creatorId: PROFILE_ID } as never;
    mockFindPost.mockResolvedValue(post);
    mockDeleteProjected.mockResolvedValue(undefined);
    mockDeletePost.mockResolvedValue(undefined);

    const res = await fetchOn({
      method: 'POST',
      path: '/xrpc/com.atproto.repo.deleteRecord',
      body: JSON.stringify({
        repo: DID,
        collection: 'app.bsky.feed.post',
        rkey: 'rkd',
      }),
      headers: { 'content-type': 'application/json' },
    });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      uri: `at://${DID}/app.bsky.feed.post/rkd`,
      success: true,
    });
    expect(mockDeletePost).toHaveBeenCalledWith(post, expect.anything());
    // The projection row is soft-deleted AND a new commit is produced
    // (deleteProjectedRecord internally snapshots the repo at the next rev).
    expect(mockDeleteProjected).toHaveBeenCalledWith(
      DID,
      'app.bsky.feed.post',
      'rkd',
    );
  });

  it('applyWrites is best-effort (no transaction): a failing write leaves the earlier ones committed', async () => {
    // The plan's "either/or" for applyWrites: I chose best-effort + a
    // `partial: true` marker (documented in the handler) rather than a DB
    // transaction, so earlier committed writes persist when a later one
    // fails and the response surfaces them.
    mockCreatePost.mockImplementation((async (data: { content?: string }) => ({
      id: `post-${data.content}`,
    })) as never);
    mockProjectNote.mockImplementation(async () => ({
      uri: `at://${DID}/app.bsky.feed.post/rka`,
      cid: 'bafkapply',
      rev: 'r1',
    }));
    // The handler routes rkey-less writes to create and rkey-carrying ones to
    // put (replace), so the three `#create` entries are rkey-less and the
    // trailing `#update` (rkey `rk-missing`) fails in `putRecordForSession`.
    const writes = [
      ...['1', '2', '3'].map((n) => ({
        $type: 'com.atproto.repo.applyWrites#create',
        collection: 'app.bsky.feed.post',
        value: { $type: 'app.bsky.feed.post', text: n },
      })),
      {
        $type: 'com.atproto.repo.applyWrites#update',
        collection: 'app.bsky.feed.post',
        rkey: 'rk-missing',
        value: { $type: 'app.bsky.feed.post', text: 'x' },
      },
    ];
    const res = await fetchOn({
      method: 'POST',
      path: '/xrpc/com.atproto.repo.applyWrites',
      body: JSON.stringify({ repo: DID, writes }),
      headers: { 'content-type': 'application/json' },
    });
    const r = res.body as {
      partial?: boolean;
      results?: Array<{ uri?: string }>;
    };
    expect(res.status).toBe(200);
    expect(r.partial).toBe(true);
    // The three creates that committed before the failure are surfaced.
    expect(r.results).toHaveLength(3);
    expect(mockProjectNote).toHaveBeenCalledTimes(3);
  });

  it('applyWrites reports partial results when best-effort (partial: true, committed subset)', async () => {
    // rkey-less #create succeeds; the following #update (rkey present →
    // putRecordForSession) fails because the rkey does not exist — the
    // committed create is returned alongside `partial: true`.
    mockCreatePost.mockResolvedValue({ id: 'post-keep' } as never);
    mockProjectNote.mockResolvedValue({
      uri: `at://${DID}/app.bsky.feed.post/rkp`,
      cid: 'bafkpartial',
      rev: 'r1',
    });
    const writes = [
      {
        $type: 'com.atproto.repo.applyWrites#create',
        collection: 'app.bsky.feed.post',
        value: { $type: 'app.bsky.feed.post', text: 'keep' },
      },
      {
        $type: 'com.atproto.repo.applyWrites#update',
        collection: 'app.bsky.feed.post',
        rkey: 'rk-missing',
        value: { $type: 'app.bsky.feed.post', text: 'fail' },
      },
    ];
    const res = await fetchOn({
      method: 'POST',
      path: '/xrpc/com.atproto.repo.applyWrites',
      body: JSON.stringify({ repo: DID, writes }),
      headers: { 'content-type': 'application/json' },
    });
    expect(res.status).toBe(200);
    expect(res.body?.partial).toBe(true);
    expect(res.body?.results).toHaveLength(1);
    expect(res.body?.results[0]?.uri).toBe(
      `at://${DID}/app.bsky.feed.post/rkp`,
    );
  });

  it('uploadBlob rejects an oversized body', async () => {
    const res = await fetchOn({
      method: 'POST',
      path: '/xrpc/com.atproto.repo.uploadBlob',
      raw: new Uint8Array(65).fill(1),
      headers: { 'content-type': 'image/png' },
    });
    // express.raw (the configured-limit first gate) rejects >64 bytes with
    // a 413 payload; the handler re-checks `maxBlobBytes` (400) as a second
    // gate, so either 413 or 400 proves the limit was enforced.
    expect([413, 400]).toContain(res.status);
    expect(mockStoreBlob).not.toHaveBeenCalled();
  });

  it('uploadBlob rejects a disallowed mime type (400)', async () => {
    const res = await fetchOn({
      method: 'POST',
      path: '/xrpc/com.atproto.repo.uploadBlob',
      raw: new Uint8Array(10).fill(1),
      headers: { 'content-type': 'application/octet-stream' },
    });
    expect(res.status).toBe(400);
    expect(res.body?.message).toContain('mime');
    expect(mockStoreBlob).not.toHaveBeenCalled();
  });

  it('uploadBlob accepts an allowed mime type within the size limit', async () => {
    mockStoreBlob.mockResolvedValue({
      cid: 'bafkblob',
      mediaId: 'media-1',
      mimeType: 'image/png',
    });
    const res = await fetchOn({
      method: 'POST',
      path: '/xrpc/com.atproto.repo.uploadBlob',
      raw: new Uint8Array(10).fill(1),
      headers: { 'content-type': 'image/png' },
    });
    expect(res.status).toBe(200);
    expect(res.body?.blob).toMatchObject({
      ref: { $link: 'bafkblob' },
      mimeType: 'image/png',
      size: 10,
    });
  });

  it('follow and like fail instead of returning an empty cid', async () => {
    // follow: projection fails -> 400, not `{ cid: '' }`.
    mockFindProfileByDid.mockResolvedValue({
      id: 'p2',
      did: 'did:web:community.example:atproto:users:bob',
    } as never);
    vi.mocked(follow).mockResolvedValue(undefined);
    mockProjectFollow.mockResolvedValue(null);
    const followRes = await fetchOn({
      method: 'POST',
      path: '/xrpc/com.atproto.repo.createRecord',
      body: JSON.stringify({
        repo: DID,
        collection: 'app.bsky.graph.follow',
        record: {
          $type: 'app.bsky.graph.follow',
          subject: 'did:web:community.example:atproto:users:bob',
        },
      }),
      headers: { 'content-type': 'application/json' },
    });
    expect(followRes.status).toBe(400);
    expect(followRes.body?.cid).not.toBe('');

    // like: projection fails -> 400.
    mockFindPostId.mockResolvedValue('post-l');
    mockFindPost.mockResolvedValue({
      id: 'post-l',
      atUri: `at://${DID}/app.bsky.feed.post/rkl`,
      cid: 'bafklike',
      reactions: [],
    } as never);
    mockReactToPost.mockResolvedValue(undefined);
    mockProjectLike.mockResolvedValue(null);
    const likeRes = await fetchOn({
      method: 'POST',
      path: '/xrpc/com.atproto.repo.createRecord',
      body: JSON.stringify({
        repo: DID,
        collection: 'app.bsky.feed.like',
        record: {
          $type: 'app.bsky.feed.like',
          subject: {
            uri: `at://${DID}/app.bsky.feed.post/rkl`,
            cid: 'bafklike',
          },
        },
      }),
      headers: { 'content-type': 'application/json' },
    });
    expect(likeRes.status).toBe(400);
    expect(likeRes.body?.cid).not.toBe('');
  });
});
