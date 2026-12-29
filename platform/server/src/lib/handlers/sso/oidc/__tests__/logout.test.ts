import { beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultConfig } from '@openpeepshq/core/config';
import type { OidcProvider } from '@openpeepshq/common/lib';
import { logout, initiateLogout } from '..';

// Unit-level test of the OIDC logout callback helpers (plan testing
// strategy): the validation and URL-building logic runs unmocked; only the
// I/O boundaries (config store, access-token revocation, JWT verification)
// are mocked.
const { revokeAccessToken, configImpl, jwtVerifyImpl, loggerObj } = vi.hoisted(
  () => {
    const noop = () => {
      /* no-op logger sink */
    };
    const loggerObj = {
      info: noop,
      warn: noop,
      error: noop,
      debug: noop,
      fatal: noop,
      trace: noop,
      child: () => loggerObj,
    };
    return {
      revokeAccessToken: vi.fn(),
      configImpl: vi.fn(),
      jwtVerifyImpl: vi.fn(),
      loggerObj,
    };
  },
);

vi.mock('@openpeepshq/core/config', async (importOriginal) => ({
  // `config` is the I/O boundary under test; the rest (incl. the real
  // `defaultConfig`, used to build typed fixtures) loads from the module.
  ...(await importOriginal<typeof import('@openpeepshq/core/config')>()),
  config: configImpl,
}));
vi.mock('@openpeepshq/core/accessTokens', () => ({
  createSignedProfileAccessToken: vi.fn(),
  revokeAccessToken,
}));
vi.mock('@openpeepshq/core/jwt', () => ({
  jwtUtil: () => Promise.resolve({ verify: jwtVerifyImpl }),
}));
vi.mock('@openpeepshq/core/log', () => ({
  logger: () => loggerObj,
}));

const provider: OidcProvider = {
  id: 'google',
  kind: 'oidc',
  name: 'Google',
  authorizationUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
  tokenUrl: 'https://oauth2.googleapis.com/token',
  userinfoUrl: 'https://openidconnect.googleapis.com/v1/userinfo',
  endSessionUrl: 'https://accounts.google.com/logout',
  clientId: 'google-client-id',
  scope: 'openid email profile',
  claimMapping: { email: 'email', handle: 'preferred_username' },
  approvalRequired: false,
};

const withoutEndSession: OidcProvider = {
  ...provider,
  endSessionUrl: undefined,
};

// A real, fully-defaulted CoreConfig (the shipped `defaultConfig`) with only
// the SSO block overridden, so the fixtures typecheck without casts and every
// required field is present.
const setConfig = (providers: OidcProvider[]) =>
  configImpl.mockResolvedValue({
    ...defaultConfig,
    sso: { ...defaultConfig.sso, oidc: providers },
  });

describe('sso oidc logout', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    jwtVerifyImpl.mockResolvedValue({ payload: { jti: 'tok-1' } });
  });

  it('fails cleanly when the provider is unknown', async () => {
    setConfig([provider]);
    await expect(logout('nope', 'token')).resolves.toMatchObject({
      ok: false,
      revoked: false,
      error: expect.stringContaining('nope'),
    });
    expect(revokeAccessToken).not.toHaveBeenCalled();
  });

  it('revokes the access token of the presented session', async () => {
    setConfig([provider]);
    const result = await logout('google', 'token');
    expect(result).toMatchObject({ ok: true, revoked: true });
    expect(revokeAccessToken).toHaveBeenCalledWith('tok-1');
  });

  it('does not fail the logout when revocation errors', async () => {
    setConfig([provider]);
    revokeAccessToken.mockRejectedValueOnce(new Error('db down'));
    await expect(logout('google', 'token')).resolves.toMatchObject({
      ok: true,
      revoked: false,
    });
  });

  it('reports ok but revoked:false when the token has no jti claim', async () => {
    setConfig([provider]);
    jwtVerifyImpl.mockResolvedValueOnce({ payload: { sub: 'no-jti' } });
    const result = await logout('google', 'token-without-jti');
    expect(result).toMatchObject({ ok: true, revoked: false });
    expect(revokeAccessToken).not.toHaveBeenCalled();
  });

  it('returns undefined when the provider has no endSessionUrl', async () => {
    setConfig([withoutEndSession]);
    await expect(initiateLogout('google')).resolves.toBeUndefined();
  });

  it('builds the end-session URL with redirect and state', async () => {
    setConfig([provider]);
    const url = await initiateLogout(
      'google',
      'https://app.example.com/signed-out',
      'st',
    );
    expect(url?.href).toBe(
      'https://accounts.google.com/logout?client_id=google-client-id&post_logout_redirect_uri=https%3A%2F%2Fapp.example.com%2Fsigned-out&state=st',
    );
  });
});
