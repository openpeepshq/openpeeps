import { beforeEach, describe, expect, it, vi } from 'vitest';

// `../config` is the only federation dependency stubbed wholesale: the real
// `../federation/peers` module must run, because a stubbed gate can accept a
// bare domain the real `new URL` rejects. `peerHostAllowed` is wrapped in a
// spy so the real allow/block decision runs while the call shape stays
// assertable. Profiles and actors stay stubbed so no row is read or written.
const testConfig = vi.hoisted(() => ({
  allowedHosts: [] as string[],
  blockedHosts: [] as string[],
}));

const state = vi.hoisted(() => ({
  existing: undefined as
    | { id: string; handle: string; activityPub?: { domain: string } }
    | undefined,
  fetched: undefined as
    | {
        uri: string;
        handle: string;
        domain: string;
        displayName?: string;
        bio?: string;
      }
    | undefined,
  fetchCalls: 0,
  upserted: null as unknown,
  fetchError: undefined as unknown,
}));

vi.mock('../config', () => ({
  config: vi.fn(),
}));
vi.mock('../federation/peers', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../federation/peers')>();
  return {
    ...actual,
    // Spied, not replaced: `vi.clearAllMocks()` clears the call history but
    // keeps the real implementation, so every case still runs the real
    // allow/block decision.
    peerHostAllowed: vi.fn(actual.peerHostAllowed),
  };
});
vi.mock('../federation/profiles', () => ({
  findProfileByHandleAndDomain: vi.fn(),
}));
vi.mock('../federation/actors', () => ({
  upsertRemoteActor: async (input: unknown) => {
    state.upserted = input;
    return (state.existing ?? {
      id: 'remote-1',
      handle: (input as { handle: string }).handle,
    }) as never;
  },
}));

import { config } from '../config';
import { peerHostAllowed } from '../federation/peers';
import { findProfileByHandleAndDomain } from '../federation/profiles';
import { parseRemoteIdentity, resolveRemoteIdentity } from './remoteResolver';

const allowMastodon = () => {
  testConfig.allowedHosts = ['mastodon.social'];
  testConfig.blockedHosts = [];
  vi.mocked(config).mockResolvedValue({
    federation: {
      allowedHosts: testConfig.allowedHosts,
      blockedHosts: testConfig.blockedHosts,
    },
  } as never);
};

beforeEach(() => {
  vi.clearAllMocks();
  allowMastodon();
  state.existing = undefined;
  state.fetched = undefined;
  state.fetchCalls = 0;
  state.upserted = null;
  state.fetchError = undefined;
  vi.mocked(findProfileByHandleAndDomain).mockImplementation(
    async () => state.existing as never,
  );
});

describe('parseRemoteIdentity', () => {
  it('parses an @handle@domain query', () => {
    expect(parseRemoteIdentity('@alice@mastodon.social')).toEqual({
      handle: 'alice',
      domain: 'mastodon.social',
    });
  });

  it('parses a bare handle@domain query without a leading @', () => {
    expect(parseRemoteIdentity('alice@mastodon.social')).toEqual({
      handle: 'alice',
      domain: 'mastodon.social',
    });
  });

  it('parses a profile URL', () => {
    expect(parseRemoteIdentity('https://mastodon.social/@alice')).toEqual({
      handle: 'alice',
      domain: 'mastodon.social',
    });
    expect(parseRemoteIdentity('https://mastodon.social/alice')).toEqual({
      handle: 'alice',
      domain: 'mastodon.social',
    });
  });

  it('lowercases and strips a trailing dot from the domain', () => {
    expect(parseRemoteIdentity('@alice@MASTODON.social.')).toEqual({
      handle: 'alice',
      domain: 'mastodon.social',
    });
  });

  it('treats a local @handle as not remote', () => {
    expect(parseRemoteIdentity('@alice')).toBeNull();
  });

  it('preserves handle casing while normalizing only the domain (docstring contract)', () => {
    // The docstring promises handles are preserved exactly as typed (no
    // lowercasing); only the domain is normalized. A silent regression to
    // lowercasing would break the `findProfileByHandleAndDomain` fast-paths
    // for mixed-case servers/handles, so pin the contract.
    expect(parseRemoteIdentity('@Alice@Mastodon.Social')).toEqual({
      handle: 'Alice',
      domain: 'mastodon.social',
    });
  });

  it('rejects a profile URL whose handle segment is empty or @-only', () => {
    // `https://host/@` parses fine as a URL and its last path segment is
    // `@`; without the empty-handle guard this would WebFinger
    // `acct:@host` and only fail at the fetch. Mirrors the `@`-form's
    // `if (!handle) return null` check.
    expect(parseRemoteIdentity('https://mastodon.social/@')).toBeNull();
    expect(parseRemoteIdentity('https://mastodon.social/')).toBeNull();
  });

  it('treats free text and whitespace as not remote', () => {
    expect(parseRemoteIdentity('alice bob')).toBeNull();
    expect(parseRemoteIdentity('')).toBeNull();
    expect(parseRemoteIdentity('hello world @x.co')).toBeNull();
  });
});

describe('resolveRemoteIdentity', () => {
  it('resolves local (null) identities without any fetch', async () => {
    const fetcher = vi.fn(async () => {
      state.fetchCalls += 1;
      return state.fetched;
    });
    // A local-only query parses to `null`; the caller passes that through
    // and the resolver must not reach the network.
    const result = await resolveRemoteIdentity(
      parseRemoteIdentity('@alice'),
      fetcher,
    );
    expect(result).toBeUndefined();
    expect(state.fetchCalls).toBe(0);
  });

  it('returns the existing profile without fetching when already ingested', async () => {
    state.existing = {
      id: 'remote-1',
      handle: 'alice',
      activityPub: { domain: 'mastodon.social' },
    };
    const fetcher = vi.fn(async () => {
      state.fetchCalls += 1;
      return state.fetched;
    });
    const result = await resolveRemoteIdentity(
      parseRemoteIdentity('@alice@mastodon.social'),
      fetcher,
    );
    expect(result).toEqual(state.existing);
    expect(state.fetchCalls).toBe(0);
  });

  it('fetches and upserts an unknown remote identity', async () => {
    state.existing = undefined;
    state.fetched = {
      uri: 'https://mastodon.social/users/alice',
      handle: 'alice',
      domain: 'mastodon.social',
      displayName: 'Alice',
    };
    const fetcher = vi.fn(async () => {
      state.fetchCalls += 1;
      return state.fetched;
    });
    const result = (await resolveRemoteIdentity(
      parseRemoteIdentity('@alice@mastodon.social'),
      fetcher,
    )) as { id: string; handle: string };
    expect(state.fetchCalls).toBe(1);
    expect(state.upserted).toMatchObject({
      uri: 'https://mastodon.social/users/alice',
      handle: 'alice',
      domain: 'mastodon.social',
      displayName: 'Alice',
    });
    expect(result.handle).toBe('alice');
    // The real gate must see a URL whose hostname is the queried domain.
    // A regression to a bare domain fails the real `new URL` check.
    expect(peerHostAllowed).toHaveBeenCalledTimes(1);
    const gateArg = vi.mocked(peerHostAllowed).mock.calls[0][0] as URL;
    expect(gateArg).toBeInstanceOf(URL);
    expect(gateArg.hostname).toBe('mastodon.social');
  });

  it('gates the queried host before the profile lookup and before the fetch', async () => {
    state.fetched = {
      uri: 'https://mastodon.social/users/alice',
      handle: 'alice',
      domain: 'mastodon.social',
    };
    const fetcher = vi.fn(async () => {
      state.fetchCalls += 1;
      return state.fetched;
    });
    await resolveRemoteIdentity(
      parseRemoteIdentity('@alice@mastodon.social'),
      fetcher,
    );
    const gateOrder = vi.mocked(peerHostAllowed).mock.invocationCallOrder[0];
    const lookupOrder = vi.mocked(findProfileByHandleAndDomain).mock
      .invocationCallOrder[0];
    const fetchOrder = fetcher.mock.invocationCallOrder[0];
    expect(gateOrder).toBeLessThan(lookupOrder);
    expect(lookupOrder).toBeLessThan(fetchOrder);
  });

  it('denies a host off the allowlist without looking it up or fetching', async () => {
    // Real denial: the queried host is simply off the allowlist. A stubbed
    // gate would hide a regression that skipped the check or passed a bare
    // domain the real `new URL` rejects.
    testConfig.allowedHosts = ['other.example'];
    vi.mocked(config).mockResolvedValue({
      federation: {
        allowedHosts: testConfig.allowedHosts,
        blockedHosts: testConfig.blockedHosts,
      },
    } as never);
    const fetcher = vi.fn(async () => {
      state.fetchCalls += 1;
      return state.fetched;
    });
    const result = await resolveRemoteIdentity(
      parseRemoteIdentity('@alice@mastodon.social'),
      fetcher,
    );
    expect(result).toBeUndefined();
    expect(state.fetchCalls).toBe(0);
    expect(findProfileByHandleAndDomain).not.toHaveBeenCalled();
    expect(peerHostAllowed).toHaveBeenCalledTimes(1);
    const gateArg = vi.mocked(peerHostAllowed).mock.calls[0][0] as URL;
    expect(gateArg).toBeInstanceOf(URL);
    expect(gateArg.hostname).toBe('mastodon.social');
  });

  it('resolves undefined when the fetch fails', async () => {
    state.existing = undefined;
    state.fetchError = new Error('network down');
    const fetcher = vi.fn(async () => {
      state.fetchCalls += 1;
      throw state.fetchError;
    });
    const result = await resolveRemoteIdentity(
      parseRemoteIdentity('@alice@mastodon.social'),
      fetcher,
    );
    expect(result).toBeUndefined();
    expect(state.fetchCalls).toBe(1);
  });
});
