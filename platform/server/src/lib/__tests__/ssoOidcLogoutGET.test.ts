import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiEndpoint } from '../../api/openpeeps/core/v1/sso/oidc/[id]/logout/GET';
import { initiateLogout, logout } from '../handlers/sso/oidc';

vi.mock('../handlers/sso/oidc', () => ({
  logout: vi.fn(),
  initiateLogout: vi.fn(),
}));

const call = (
  query: { postLogoutRedirectUri?: string; state?: string } = {},
) => {
  const url = new URL(
    `https://app.example.com/api/openpeeps/core/v1/sso/oidc/kc/logout`,
  );
  return apiEndpoint.handle({
    body: {},
    query,
    param: { id: 'kc' },
    event: {
      url,
      request: new Request(url, { headers: { authorization: 'Bearer tok' } }),
    },
  });
};

const redirectQuery = {
  postLogoutRedirectUri: 'https://app.example.com/auth/login',
  state: 'st',
};

describe('GET /sso/oidc/{id}/logout', () => {
  beforeEach(() => {
    vi.mocked(logout)
      .mockReset()
      .mockResolvedValue({ ok: true, revoked: true });
    vi.mocked(initiateLogout).mockReset().mockResolvedValue(undefined);
  });

  it('only revokes when no redirect is requested', async () => {
    await expect(call()).resolves.toEqual({ ok: true, revoked: true });
    expect(logout).toHaveBeenCalledWith('kc', 'tok');
    expect(initiateLogout).not.toHaveBeenCalled();
  });

  it('also returns the end-session URL when a redirect is requested', async () => {
    vi.mocked(initiateLogout).mockResolvedValue(
      new URL('https://idp.example.com/logout?state=st'),
    );
    await expect(call(redirectQuery)).resolves.toEqual({
      ok: true,
      revoked: true,
      url: 'https://idp.example.com/logout?state=st',
    });
    expect(initiateLogout).toHaveBeenCalledWith(
      'kc',
      'https://app.example.com/auth/login',
      'st',
    );
  });

  it('omits the URL when the provider has no end-session endpoint', async () => {
    const result = await call(redirectQuery);
    expect(result).toMatchObject({ ok: true, revoked: true });
    expect((result as { url?: string }).url).toBeUndefined();
  });
});
