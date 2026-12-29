/** @vitest-environment jsdom */
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readSsoLogoutState } from '../../lib/ssoLogoutState';
import { useSsoLogout, type SsoLogoutResult } from './useSsoLogout';

const calls: string[] = [];
const endpoint = vi.fn();
const localLogout = vi.fn();
const assign = vi.fn();
let ssoProvider: string | undefined;

const token = () =>
  `e30.${btoa(
    JSON.stringify({
      identities: { profile: 'p1', account: 'a1' },
      scopes: [],
      ssoProvider,
    }),
  )}.x`;

vi.mock('../../contexts/openpeeps', () => ({
  useOpenpeeps: () => ({
    client: { sso: { oidc: { logout: endpoint } } },
    openpeepsApi: { logoutAction: () => localLogout },
  }),
}));
vi.mock('../../contexts/credentialsStore', () => ({
  useCredentialsStore: () => ({
    credentialsStore: { get: async () => ({ token: token() }) },
  }),
}));
vi.mock('../../components/server-data/context', () => ({
  useServerInfo: () => ({
    sso: { generic: [], oidc: [{ id: 'kc', name: 'Keycloak' }] },
  }),
}));

const runLogout = async (): Promise<SsoLogoutResult> => {
  let logout!: ReturnType<typeof useSsoLogout>;
  const Probe = () => {
    logout = useSsoLogout();
    return null;
  };
  const root = createRoot(document.createElement('div'));
  act(() => root.render(createElement(Probe)));
  const result = await logout();
  act(() => root.unmount());
  return result;
};

describe('useSsoLogout', () => {
  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('location', { origin: 'https://app.example.com', assign });
    sessionStorage.clear();
    calls.length = 0;
    ssoProvider = 'kc';
    endpoint.mockReset().mockImplementation(async () => {
      calls.push('endpoint');
      return {
        data: {
          ok: true,
          revoked: true,
          url: 'https://idp.example.com/logout',
        },
      };
    });
    localLogout.mockReset().mockImplementation(async () => {
      calls.push(`local:${readSsoLogoutState() ? 'pending' : 'none'}`);
      return { pushCleanup: 'ok' };
    });
    assign.mockReset().mockImplementation(() => calls.push('redirect'));
  });
  afterEach(() => vi.unstubAllGlobals());

  it('revokes, logs out locally, then leaves for the provider', async () => {
    await expect(runLogout()).resolves.toEqual({
      pushCleanup: 'ok',
      redirectedTo: 'idp',
    });
    expect(calls).toEqual(['endpoint', 'local:pending', 'redirect']);
    expect(endpoint).toHaveBeenCalledWith({
      pathParameters: { id: 'kc' },
      queryParameters: {
        postLogoutRedirectUri: 'https://app.example.com/auth/login?loggedOut=1',
        state: readSsoLogoutState(),
      },
    });
    expect(assign).toHaveBeenCalledWith('https://idp.example.com/logout');
  });

  it.each([undefined, 'removed-provider'])(
    'stays local for a session of provider %s',
    async (id) => {
      ssoProvider = id;
      await expect(runLogout()).resolves.toEqual({ pushCleanup: 'ok' });
      expect(calls).toEqual(['local:none']);
    },
  );

  it('leaves for the provider even if revoking the token failed', async () => {
    endpoint.mockResolvedValue({
      data: { ok: true, revoked: false, url: 'https://idp.example.com/logout' },
    });
    await expect(runLogout()).resolves.toMatchObject({ redirectedTo: 'idp' });
    expect(assign).toHaveBeenCalledWith('https://idp.example.com/logout');
  });

  it('stays local when the provider has no end-session URL', async () => {
    endpoint.mockResolvedValue({ data: { ok: true, revoked: true } });
    await expect(runLogout()).resolves.toEqual({ pushCleanup: 'ok' });
    expect(calls).toEqual(['local:none']);
  });

  it.each([
    ['rejects', () => Promise.reject(new Error('offline'))],
    ['returns an error', async () => ({ error: { status: 404 } })],
  ])('still logs out locally when the server call %s', async (_, respond) => {
    endpoint.mockImplementation(respond);
    await expect(runLogout()).resolves.toEqual({ pushCleanup: 'ok' });
    expect(calls).toEqual(['local:none']);
  });
});
