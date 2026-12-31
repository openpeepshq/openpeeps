import { beforeEach, describe, expect, it, vi } from 'vitest';
import { jwtUtil } from '../jwt';
import { findAccessToken } from './finders';
import {
  createSignedProfileAccessToken,
  refreshSignedAccessToken,
} from './tokens';

vi.mock('../jwt', () => ({ jwtUtil: vi.fn() }));
vi.mock('./finders', () => ({
  findAccessToken: vi.fn(),
  isRevoked: async () => false,
}));
vi.mock('./mutations', () => ({
  createAccessToken: vi.fn(async (_profile, data) => data),
  revokeAccessToken: vi.fn(),
}));
vi.mock('../profiles/finders', () => ({
  findProfile: async () => ({ id: 'p1' }),
}));
vi.mock('../accounts/finders', () => ({
  findAccount: async () => ({ id: 'a1' }),
}));

const sign = vi.fn();
const exp = Math.floor(Date.now() / 1000) + 3600;

describe('SSO provider claim', () => {
  beforeEach(() => {
    sign.mockReset().mockResolvedValue('signed');
  });

  it('is signed into the session without marking it as delegated', async () => {
    vi.mocked(jwtUtil).mockResolvedValue({
      sign,
      verify: async () => ({ payload: { exp } }),
    } as never);
    await createSignedProfileAccessToken({
      name: 'sso:oidc',
      expirationTime: '1w',
      ssoProvider: 'keycloak',
      ssoSubject: 'sub1',
      ssoSessionId: 'sid1',
    });
    const { payload } = sign.mock.calls[0]![0];
    expect(payload).toMatchObject({
      ssoProvider: 'keycloak',
      ssoSubject: 'sub1',
      ssoSessionId: 'sid1',
    });
    expect(payload.identities.client).toBeUndefined();
  });

  it('survives a session refresh', async () => {
    vi.mocked(jwtUtil).mockResolvedValue({
      sign,
      verify: async () => ({
        payload: {
          jti: 'jti1',
          exp,
          identities: { profile: 'p1', account: 'a1' },
          scopes: [],
          ssoProvider: 'keycloak',
          ssoSubject: 'sub1',
          ssoSessionId: 'sid1',
        },
      }),
    } as never);
    vi.mocked(findAccessToken).mockResolvedValue({
      signedToken: 'old',
      name: 'sso:oidc',
    } as never);
    await expect(refreshSignedAccessToken('old')).resolves.toBeDefined();
    expect(sign.mock.calls[0]![0].payload).toMatchObject({
      ssoProvider: 'keycloak',
      ssoSubject: 'sub1',
      ssoSessionId: 'sid1',
    });
  });
});
