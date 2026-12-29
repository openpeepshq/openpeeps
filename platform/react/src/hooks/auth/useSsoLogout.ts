import { ssoProviderOfJwt } from '@openpeepshq/common/lib';
import { uuidv7 } from 'uuidv7';
import { useServerInfo } from '../../components/server-data/context';
import { useCredentialsStore } from '../../contexts/credentialsStore';
import { useOpenpeeps } from '../../contexts/openpeeps';
import type { LogoutResult } from '../../contexts/openpeeps/hooks/auth';
import {
  LOGGED_OUT_PARAM,
  storeSsoLogoutState,
} from '../../lib/ssoLogoutState';

export interface SsoLogoutResult extends LogoutResult {
  /** Set when the browser is leaving for the provider: do not navigate. */
  redirectedTo?: 'idp';
}

/**
 * Logout that also ends the identity provider's session when the user signed
 * in through OIDC. Web only: it leaves the app with a full-page navigation.
 */
export const useSsoLogout = () => {
  const { client, openpeepsApi } = useOpenpeeps();
  const { credentialsStore } = useCredentialsStore();
  const { sso } = useServerInfo();
  const logout = openpeepsApi.logoutAction();

  const endProviderSession = async (state: string) => {
    const providerId = ssoProviderOfJwt((await credentialsStore.get())?.token);
    const provider = sso?.oidc.find(({ id }) => id === providerId);
    if (!provider) return undefined;
    const response = await client.sso.oidc.logout({
      pathParameters: { id: provider.id },
      queryParameters: {
        postLogoutRedirectUri: `${window.location.origin}/auth/login?${LOGGED_OUT_PARAM}=1`,
        state,
      },
    });
    return 'data' in response ? response.data.url : undefined;
  };

  return async (): Promise<SsoLogoutResult> => {
    const state = uuidv7();
    // Runs before the local logout, which discards the token this needs. A
    // failure must not keep the user signed in, so it falls back to local-only.
    const url = await endProviderSession(state).catch(() => undefined);
    // Stored before the local logout: losing the session can route to the
    // login page, which must not start a new SSO sign-in while we are leaving.
    if (url) storeSsoLogoutState(state);
    const result = await logout();
    if (!url) return result;
    window.location.assign(url);
    return { ...result, redirectedTo: 'idp' };
  };
};
