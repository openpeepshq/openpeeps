import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import { fetchOn } from '../lib/__tests__/httpTest';

// These route tests import the real (un-mocked) `@openpeepshq/core/accounts`
// transitively via `./xrpc`, which pulls in bcrypt on first load — give the
// suite headroom for that one-time cold import.
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

vi.mock('@openpeepshq/core/atproto', () => ({
  atprotoIsActive: vi.fn(async () => true),
  loadLocalAtprotoIdentity: vi.fn(),
  describeRepo: vi.fn(),
  getRecord: vi.fn(),
  listRecords: vi.fn(),
  getLatestCommit: vi.fn(),
  getRepoCarStream: vi.fn(),
  getRepoSnapshot: vi.fn(),
  getRepoStatus: vi.fn(),
  handleTxtRecord: vi.fn((did: string) => `did=${did}`),
  requestRelayCrawl: vi.fn(),
  listRepos: vi.fn(),
  listBlobsForDid: vi.fn(),
  readBlobBytes: vi.fn(),
  getProfileView: vi.fn(),
  getProfileViews: vi.fn(),
  getAuthorFeed: vi.fn(),
  getPostsByAtUris: vi.fn(),
  getPostThread: vi.fn(),
  getFollows: vi.fn(),
  getFollowers: vi.fn(),
  getRelationships: vi.fn(),
  createAtprotoTokens: vi.fn(),
  verifyAtprotoRefresh: vi.fn(),
  ATPROTO_ACCESS_SCOPE: 'com.atproto.access',
}));

vi.mock('@openpeepshq/core/config', () => ({
  config: vi.fn(async () => ({
    atproto: { handleDomain: 'community.example' },
  })),
}));

const DOMAIN = 'community.example';
const ALICE_DID = `did:web:${DOMAIN}:atproto:users:alice`;

const aliceIdentity = {
  id: 'p1',
  handle: 'alice',
  did: ALICE_DID,
  atHandle: `alice.${DOMAIN}`,
  publicKeyDid: 'did:key:z',
  privateKey: 'k',
};

describe('atproto xrpc read surface', () => {
  // Warm the (un-mocked) `./xrpc` module once — it transitively loads bcrypt
  // via `@openpeepshq/core/accounts`. Without this the first route test pays
  // the cold import and can exceed the default 5s timeout.
  beforeAll(async () => {
    await import('./xrpc');
  });

  beforeEach(async () => {
    // `vi.resetModules()` does NOT re-run the `vi.mock` factory, so the
    // factory's `vi.fn()` instances (and any `mockResolvedValue` set by a
    // prior test) would leak into the next test and turn 404s into 200s.
    // Reset every mock fn on the atproto module instead; each test re-sets
    // what it needs.
    const core = await import('@openpeepshq/core/atproto');
    for (const value of Object.values(core as Record<string, unknown>)) {
      if (typeof value === 'function' && (value as { mock?: unknown }).mock) {
        vi.mocked(value as unknown as () => unknown).mockReset();
      }
    }
  });

  const mount = async () => {
    const { atprotoXrpcRouter } = await import('./xrpc');
    const app = express();
    app.use('/xrpc', atprotoXrpcRouter());
    return app;
  };

  it('describeServer advertises the handle domain', async () => {
    const app = await mount();
    const res = await fetchOn(app, '/xrpc/com.atproto.server.describeServer');
    expect(res.status).toBe(200);
    expect(res.json().availableUserDomains).toEqual([`.${DOMAIN}`]);
    expect(res.json().inviteCodeRequired).toBe(false);
  });

  it('listRepos maps commitCid to head', async () => {
    const { listRepos } = await import('@openpeepshq/core/atproto');
    vi.mocked(listRepos).mockResolvedValue({
      repos: [{ did: ALICE_DID, head: 'bafyhead1', rev: '3rev' }],
      cursor: ALICE_DID,
    });
    const app = await mount();
    const res = await fetchOn(app, '/xrpc/com.atproto.sync.listRepos');
    expect(res.status).toBe(200);
    expect(res.json().repos).toEqual([
      { did: ALICE_DID, head: 'bafyhead1', rev: '3rev' },
    ]);
  });

  it('getRepo returns a CAR with the ipld.car content type', async () => {
    const { getRepoCarStream } = await import('@openpeepshq/core/atproto');
    vi.mocked(getRepoCarStream).mockResolvedValue({
      rev: '3rev',
      commitCid: 'bafyhead1',
      car: new Uint8Array([0x0a, 0x01, 0x00, 0xde, 0xad, 0xbe, 0xef]),
    } as unknown as Awaited<ReturnType<typeof getRepoCarStream>>);
    const app = await mount();
    const res = await fetchOn(
      app,
      `/xrpc/com.atproto.sync.getRepo?did=${ALICE_DID}`,
    );
    expect(res.status).toBe(200);
    expect(res.contentType).toContain('application/vnd.ipld.car');
  });

  it('getBlob returns bytes with the stored mime type and hardening headers', async () => {
    const { readBlobBytes } = await import('@openpeepshq/core/atproto');
    vi.mocked(readBlobBytes).mockResolvedValue({
      bytes: new Uint8Array([1, 2, 3]),
      mimeType: 'image/png',
    } as unknown as Awaited<ReturnType<typeof readBlobBytes>>);
    const app = await mount();
    const res = await fetchOn(
      app,
      '/xrpc/com.atproto.sync.getBlob?cid=bafkblob',
    );
    expect(res.status).toBe(200);
    expect(res.contentType).toContain('image/png');
    // Served blob bytes must not be interpretable as an active document by
    // browsers: nosniff stops MIME sniffing, the attachment disposition keeps
    // it out of a navigation context, and the sandboxed CSP blocks scripts.
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('content-disposition')).toBe('attachment');
    expect(res.headers.get('content-security-policy')).toBe(
      "default-src 'none'; sandbox",
    );
  });

  it('getBlob returns 404 for an unknown cid', async () => {
    const app = await mount();
    const res = await fetchOn(
      app,
      '/xrpc/com.atproto.sync.getBlob?cid=bafk404',
    );
    expect(res.status).toBe(404);
    expect(res.json().error).toBe('NotFound');
  });

  it('read routes need no session', async () => {
    const {
      loadLocalAtprotoIdentity,
      describeRepo,
      getRecord,
      listRecords,
      getLatestCommit,
      getRepoStatus,
      listRepos,
    } = await import('@openpeepshq/core/atproto');
    vi.mocked(loadLocalAtprotoIdentity).mockResolvedValue(aliceIdentity);
    vi.mocked(describeRepo).mockResolvedValue({
      handle: aliceIdentity.atHandle,
      did: ALICE_DID,
      collections: ['app.bsky.feed.post'],
    });
    vi.mocked(getRecord).mockResolvedValue({
      uri: 'at://x/app.bsky.feed.post/3r',
      cid: 'bafyrec',
      value: { $type: 'app.bsky.feed.post', text: 'hi' },
    });
    vi.mocked(listRecords).mockResolvedValue({
      records: [],
      cursor: undefined,
    });
    vi.mocked(listRepos).mockResolvedValue({ repos: [], cursor: undefined });
    vi.mocked(getLatestCommit).mockResolvedValue({
      cid: 'bafyhead',
      rev: '3rev',
    });
    vi.mocked(getRepoStatus).mockResolvedValue({
      did: ALICE_DID,
      active: true,
      rev: '3rev',
    });

    const app = await mount();

    const readPaths = [
      '/xrpc/com.atproto.server.describeServer',
      `/xrpc/com.atproto.identity.resolveHandle?handle=alice`,
      `/xrpc/com.atproto.repo.describeRepo?repo=alice`,
      `/xrpc/com.atproto.repo.getRecord?repo=alice&collection=app.bsky.feed.post&rkey=3r`,
      `/xrpc/com.atproto.repo.listRecords?repo=alice&collection=app.bsky.feed.post`,
      `/xrpc/com.atproto.sync.getLatestCommit?did=${ALICE_DID}`,
      `/xrpc/com.atproto.sync.getRepoStatus?did=${ALICE_DID}`,
      `/xrpc/com.atproto.sync.getRecord?did=${ALICE_DID}&collection=app.bsky.feed.post&rkey=3r`,
      `/xrpc/com.atproto.sync.listRepos`,
    ];

    // None of these requests carries an Authorization header — every read
    // NSID must answer 200 on its own.
    for (const path of readPaths) {
      const res = await fetchOn(app, path);
      expect(res.status, path).toBe(200);
    }

    // getRepoStatus never 404s: an unknown DID reports inactive.
    vi.mocked(getLatestCommit).mockResolvedValueOnce(
      null as unknown as Awaited<ReturnType<typeof getLatestCommit>>,
    );
    vi.mocked(getRepoStatus).mockResolvedValue({
      did: ALICE_DID.replace('alice', 'ghost'),
      active: false,
      // getRepoStatus only ever reports 'inactive' (a never-committed repo
      // reads as deactivated, not taken down — see repos.getRepoStatus).
      status: 'inactive',
    });
    const status = await fetchOn(
      app,
      `/xrpc/com.atproto.sync.getRepoStatus?did=${ALICE_DID.replace(
        'alice',
        'ghost',
      )}`,
    );
    expect(status.status).toBe(200);
    expect(status.json().active).toBe(false);
    // An unknown DID (no identity, no commit) is 'inactive': repos.ts
    // reports takendown only for a known DID whose latest commit is gone.
    expect(status.json().status).toBe('inactive');

    // The "no session" property is falsifiable: verify the router itself
    // has no auth middleware by checking that a write route (which DOES
    // require a session) returns 401 for the same header-less request.
    const writeRes = await fetchOn(app, '/xrpc/com.atproto.repo.createRecord', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        collection: 'app.bsky.feed.post',
        record: { $type: 'app.bsky.feed.post', text: 'x' },
      }),
    });
    expect(writeRes.status).toBe(401);
  });

  it('resolveHandle returns 400 for missing handle', async () => {
    const app = await mount();
    const res = await fetchOn(app, '/xrpc/com.atproto.identity.resolveHandle');
    expect(res.status).toBe(400);
    expect(res.json().error).toBe('InvalidRequest');
    expect(res.json().message).toBe('handle required');
  });

  it('resolveHandle returns 404 for unknown handle', async () => {
    const app = await mount();
    const res = await fetchOn(
      app,
      '/xrpc/com.atproto.identity.resolveHandle?handle=ghost',
    );
    expect(res.status).toBe(404);
    expect(res.json().error).toBe('NotFound');
    expect(res.json().message).toBe('Unknown handle');
  });

  it('describeRepo returns 400 for missing repo', async () => {
    const app = await mount();
    const res = await fetchOn(app, '/xrpc/com.atproto.repo.describeRepo');
    expect(res.status).toBe(400);
    expect(res.json().message).toBe('repo required');
  });

  it('describeRepo returns 404 for unknown repo', async () => {
    const app = await mount();
    const res = await fetchOn(
      app,
      '/xrpc/com.atproto.repo.describeRepo?repo=ghost',
    );
    expect(res.status).toBe(404);
    expect(res.json().error).toBe('NotFound');
    expect(res.json().message).toBe('Unknown repo');
  });

  it('getRecord returns 400 for missing params', async () => {
    const app = await mount();
    const res = await fetchOn(
      app,
      '/xrpc/com.atproto.repo.getRecord?repo=alice',
    );
    expect(res.status).toBe(400);
    expect(res.json().message).toBe('repo, collection, and rkey required');
  });

  it('listRecords returns 400 for missing params', async () => {
    const app = await mount();
    const res = await fetchOn(
      app,
      '/xrpc/com.atproto.repo.listRecords?repo=alice',
    );
    expect(res.status).toBe(400);
    expect(res.json().message).toBe('repo and collection required');
  });

  it('sync.getLatestCommit returns 400 for missing did', async () => {
    const app = await mount();
    const res = await fetchOn(app, '/xrpc/com.atproto.sync.getLatestCommit');
    expect(res.status).toBe(400);
    expect(res.json().message).toBe('did required');
  });

  it('sync.getLatestCommit returns 404 for unknown repo', async () => {
    const { getLatestCommit } = await import('@openpeepshq/core/atproto');
    vi.mocked(getLatestCommit).mockResolvedValue(null);
    const app = await mount();
    const res = await fetchOn(
      app,
      `/xrpc/com.atproto.sync.getLatestCommit?did=${ALICE_DID}`,
    );
    expect(res.status).toBe(404);
    expect(res.json().error).toBe('NotFound');
    expect(res.json().message).toBe('Unknown repo');
  });

  it('sync.getRepo returns 400 for missing did', async () => {
    const app = await mount();
    const res = await fetchOn(app, '/xrpc/com.atproto.sync.getRepo');
    expect(res.status).toBe(400);
    expect(res.json().message).toBe('did required');
  });

  it('sync.getRepo returns 404 for unknown repo', async () => {
    const { getRepoCarStream } = await import('@openpeepshq/core/atproto');
    vi.mocked(getRepoCarStream).mockResolvedValue(null);
    const app = await mount();
    const res = await fetchOn(
      app,
      `/xrpc/com.atproto.sync.getRepo?did=${ALICE_DID}`,
    );
    expect(res.status).toBe(404);
    expect(res.json().error).toBe('NotFound');
    expect(res.json().message).toBe('Unknown repo');
  });

  it('sync.getBlob returns 400 for missing cid', async () => {
    const app = await mount();
    const res = await fetchOn(app, '/xrpc/com.atproto.sync.getBlob');
    expect(res.status).toBe(400);
    expect(res.json().message).toBe('cid required');
  });

  it('sync.requestCrawl requires an AT Protocol session', async () => {
    // Each hit triggers an outbound POST to the configured relay, so the
    // route is session-gated like the write surface: a header-less request
    // is rejected before requestRelayCrawl is reached.
    const { requestRelayCrawl } = await import('@openpeepshq/core/atproto');
    const app = await mount();
    const res = await fetchOn(app, '/xrpc/com.atproto.sync.requestCrawl', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ hostname: 'relay.example' }),
    });
    expect(res.status).toBe(401);
    expect(res.json().error).toBe('AuthenticationRequired');
    expect(requestRelayCrawl).not.toHaveBeenCalled();
  });
});
