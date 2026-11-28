import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  type PublicProfile,
  publicProfileSchema,
  searchResultSchema,
} from '@openpeepshq/common';
import { parseRemoteIdentity, PREPENDED_SCORE } from '@openpeepshq/core/search';

const h = vi.hoisted(() => ({
  searchProfiles: vi.fn(
    async () =>
      [] as Array<{
        score: number;
        data: {
          handle: string;
          activityPub?: { domain: string };
          inboxUrl?: string;
          sharedInboxUrl?: string;
        };
      }>,
  ),
  resolveRemoteIdentity: vi.fn(async () => undefined as unknown),
  ensureLocalProfile: vi.fn(async () => undefined),
  fedifyRemoteIdentityFetcher: vi.fn(),
}));

vi.mock('#lib/auth', () => ({
  ensureLocalProfile: h.ensureLocalProfile,
}));
vi.mock('@openpeepshq/core/search', async (importOriginal) => {
  // Pull the real `parseRemoteIdentity` / `PREPENDED_SCORE` from the module so
  // the test asserts against the actual parser and sentinel, and mock only the
  // DB/network-touching resolver and the local index.
  const actual =
    await importOriginal<typeof import('@openpeepshq/core/search')>();
  return {
    ...actual,
    searchProfiles: h.searchProfiles,
    resolveRemoteIdentity: h.resolveRemoteIdentity,
  };
});
vi.mock('#lib/remoteIdentityFetch', () => ({
  fedifyRemoteIdentityFetcher: h.fedifyRemoteIdentityFetcher,
}));

import { apiEndpoint } from './GET';
beforeEach(() => {
  h.searchProfiles.mockReset().mockResolvedValue([]);
  h.resolveRemoteIdentity.mockReset().mockResolvedValue(undefined);
});

const event = { context: { authData: { profileId: 'p-1' } } };
const call = (query: Record<string, unknown>) =>
  apiEndpoint.handle({ body: {}, query, param: {}, event });

/** A stored (pre-schema) federated profile, including private actor columns. */
const remoteProfile = {
  id: 'a0000000-0000-4000-8000-000000000000',
  type: 'federated' as const,
  handle: 'alice',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  activityPub: { domain: 'mastodon.social' },
  // Private actor columns that must never appear in the public response.
  inboxUrl: 'https://mastodon.social/users/alice/inbox',
  sharedInboxUrl: 'https://mastodon.social/inbox',
  uri: 'https://mastodon.social/users/alice',
};

/** A minimal valid local (public) profile row for the index results. */
const localProfile = {
  id: 'b0000000-0000-4000-8000-000000000000',
  type: 'local' as const,
  handle: 'bob',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

describe('GET /search/profiles remote-identity resolution', () => {
  it('resolves a remote identity and prepends the profile on the first page', async () => {
    h.searchProfiles.mockResolvedValueOnce([]);
    h.resolveRemoteIdentity.mockResolvedValueOnce(remoteProfile);

    const result = (await call({ q: '@alice@mastodon.social' })) as Array<{
      score: number;
      data: unknown;
    }>;

    // The handler parses the query once and passes the parsed identity (not
    // the raw string) to the resolver, wired with the exported fetcher seam.
    expect(h.resolveRemoteIdentity).toHaveBeenCalledTimes(1);
    expect(h.resolveRemoteIdentity).toHaveBeenCalledWith(
      { handle: 'alice', domain: 'mastodon.social' },
      h.fedifyRemoteIdentityFetcher,
    );
    expect(result).toEqual([{ score: PREPENDED_SCORE, data: remoteProfile }]);
  });

  it('prepends with a finite score that survives JSON serialization', async () => {
    // Regression: `Infinity` as the sentinel outranked every `ts_rank` score
    // but failed riddl's output validation (`score: z.number()` rejects
    // `Infinity`) and rendered as `null` in the serialized payload. The
    // prepended score must stay first *and* be a JSON-representable number.
    h.searchProfiles.mockResolvedValueOnce([
      { score: 0.99, data: { handle: 'a' } },
    ]);
    h.resolveRemoteIdentity.mockResolvedValueOnce(remoteProfile);

    const result = (await call({ q: '@alice@mastodon.social' })) as Array<{
      score: number;
      data: unknown;
    }>;

    const [first] = result;
    expect(Number.isFinite(first.score)).toBe(true);
    expect(first.score).toBe(PREPENDED_SCORE);
    expect(first.score).toBeGreaterThan(0.99);
    expect(JSON.parse(JSON.stringify(first))).toEqual(first);
  });

  it('yields exactly one federated result, not a duplicate of the index hit', async () => {
    // The same identity is returned by both the local index and the resolver;
    // it must appear once (the index hit is kept, the prepend is skipped).
    const indexHit = { score: 5, data: remoteProfile };
    h.searchProfiles.mockResolvedValueOnce([indexHit]);
    h.resolveRemoteIdentity.mockResolvedValueOnce(remoteProfile);

    const result = (await call({ q: '@alice@mastodon.social' })) as Array<{
      score: number;
      data: unknown;
    }>;

    expect(result).toHaveLength(1);
    expect(result).toEqual([indexHit]);
  });

  it('still prepends when a local profile shares the bare handle (different domain)', async () => {
    h.searchProfiles.mockResolvedValueOnce([
      { score: 5, data: { handle: 'alice' } },
    ]);
    h.resolveRemoteIdentity.mockResolvedValueOnce(remoteProfile);

    const result = (await call({ q: '@alice@mastodon.social' })) as Array<{
      score: number;
      data: { handle: string };
    }>;

    expect(result).toEqual([
      { score: PREPENDED_SCORE, data: remoteProfile },
      { score: 5, data: { handle: 'alice' } },
    ]);
  });

  it('skips resolution for a local query', async () => {
    h.searchProfiles.mockResolvedValueOnce([
      { score: 1, data: { handle: 'bob' } },
    ]);

    await call({ q: 'bob' });

    // A local query parses to `null`, so the resolver is never invoked.
    expect(h.resolveRemoteIdentity).not.toHaveBeenCalled();
  });

  it('skips resolution past the first page', async () => {
    h.searchProfiles.mockResolvedValueOnce([]);

    await call({ q: '@alice@mastodon.social', offset: 15 });

    expect(h.resolveRemoteIdentity).not.toHaveBeenCalled();
  });

  it('degrades to local-only results (no error) when the fetcher finds nothing', async () => {
    h.searchProfiles.mockResolvedValueOnce([
      { score: 1, data: { handle: 'bob' } },
    ]);
    h.resolveRemoteIdentity.mockResolvedValueOnce(undefined);

    const result = (await call({ q: '@alice@mastodon.social' })) as Array<{
      data: { handle: string };
    }>;

    expect(result).toEqual([{ score: 1, data: { handle: 'bob' } }]);
  });

  it('strips private actor columns (inboxUrl) from the public response', async () => {
    // Regression (#279 review #1): a federated row carries `inboxUrl` /
    // `sharedInboxUrl` / `uri` internally, but the `Output` schema (an
    // allowlist) must not surface them. Assert against the resolved Output so
    // the guarantee is pinned regardless of the mapping layer.
    h.searchProfiles.mockResolvedValueOnce([
      { score: 0.5, data: localProfile },
    ]);
    h.resolveRemoteIdentity.mockResolvedValueOnce(remoteProfile);

    const raw = (await call({ q: '@alice@mastodon.social' })) as Array<{
      score: number;
      data: unknown;
    }>;

    // The handler returns the stored row (with private columns) …
    expect(raw[0].data).toMatchObject({
      inboxUrl: 'https://mastodon.social/users/alice/inbox',
    });
    // … but the endpoint's declared Output strips them, so the serialized
    // response (what riddl's parseOutput returns) has no actor columns. The
    // `searchResultSchema` factory types its argument as a bare `z.ZodType`
    // (erasing the output to `unknown`), so cast the parsed result to the
    // shape the `Output` contract actually produces.
    const output = searchResultSchema(publicProfileSchema).parse(raw) as {
      score: number;
      data: PublicProfile;
    }[];
    for (const item of output) {
      expect(item.data).not.toHaveProperty('inboxUrl');
      expect(item.data).not.toHaveProperty('sharedInboxUrl');
      expect(item.data).not.toHaveProperty('uri');
      expect(item.data).not.toHaveProperty('publicKeyPem');
    }
    expect(output[0].data.activityPub).toEqual({
      domain: 'mastodon.social',
    });
  });
});

// Sanity: the real parser the handler relies on.
describe('parseRemoteIdentity (handler gate)', () => {
  it('parses the identity the resolver is wired with', () => {
    expect(parseRemoteIdentity('@alice@mastodon.social')).toEqual({
      handle: 'alice',
      domain: 'mastodon.social',
    });
    expect(parseRemoteIdentity('bob')).toBeNull();
  });
});
