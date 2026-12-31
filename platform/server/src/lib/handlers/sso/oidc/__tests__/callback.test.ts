import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSignedProfileAccessToken } from '@openpeepshq/core/accessTokens';
import { findAccountByEmail } from '@openpeepshq/core/accounts';
import { callback } from '..';

vi.mock('@openpeepshq/core/config', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@openpeepshq/core/config')>();
  const provider = {
    id: 'kc',
    name: 'Keycloak',
    authorizationUrl: 'https://idp.example.com/auth',
    tokenUrl: 'https://idp.example.com/token',
    userinfoUrl: 'https://idp.example.com/userinfo',
    clientId: 'openpeeps',
    scope: 'openid email',
    claimMapping: { email: 'email', handle: 'preferred_username' },
    approvalRequired: false,
  };
  return {
    ...actual,
    config: async () => ({
      ...actual.defaultConfig,
      sso: { ...actual.defaultConfig.sso, oidc: [provider] },
    }),
  };
});
vi.mock('@openpeepshq/core/accessTokens', () => ({
  createSignedProfileAccessToken: vi.fn(async () => ({ signedToken: 'tok' })),
  revokeAccessToken: vi.fn(),
}));
vi.mock('@openpeepshq/core/accounts', () => ({
  findAccountByEmail: vi.fn(),
  createAccount: async () => ({ account: { id: 'a1' }, profile: { id: 'p1' } }),
}));
vi.mock('@openpeepshq/core/profiles', () => ({
  findNewFreeHandle: async () => 'ada',
  createProfile: vi.fn(),
  listProfilesByAccount: async () => [{ id: 'p1' }],
}));
vi.mock('@openpeepshq/core/server', () => ({
  serverRootUrl: async () => 'https://app.example.com',
}));
vi.mock('@openpeepshq/core/redis', () => ({
  getSharedConnection: async () => ({
    get: async () => JSON.stringify({ codeVerifier: 'v' }),
    del: async () => 1,
  }),
}));

// The provider has no JWKS URL, so the callback decodes this unverified.
const idToken = `e30.${Buffer.from(
  JSON.stringify({ sub: 'ada-sub', sid: 'sid1' }),
).toString('base64url')}.`;

describe('OIDC callback', () => {
  beforeEach(() => {
    vi.mocked(createSignedProfileAccessToken).mockClear();
    vi.stubGlobal('fetch', async (input: string | URL | Request) =>
      Response.json(
        String(input).endsWith('/token')
          ? { access_token: 'at', id_token: idToken }
          : {
              sub: 'userinfo-sub',
              email: 'ada@example.com',
              preferred_username: 'ada',
            },
      ),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    ['an existing', { id: 'a1' }],
    ['a new', undefined],
  ])(
    'issues a session that names its provider for %s account',
    async (_, account) => {
      vi.mocked(findAccountByEmail).mockResolvedValue(account as never);
      await expect(
        callback('kc', { code: 'c', state: 's' }),
      ).resolves.toMatchObject({ success: true, token: 'tok' });
      expect(createSignedProfileAccessToken).toHaveBeenCalledWith(
        expect.objectContaining({
          ssoProvider: 'kc',
          ssoSubject: 'ada-sub',
          ssoSessionId: 'sid1',
        }),
      );
    },
  );
});
