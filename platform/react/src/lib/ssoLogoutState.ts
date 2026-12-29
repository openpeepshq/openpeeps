const STORAGE_KEY = 'openpeeps:sso-logout-state';

/** Marks the login page as the landing page of an SSO logout. */
export const LOGGED_OUT_PARAM = 'loggedOut';

export const storeSsoLogoutState = (state: string): void =>
  sessionStorage.setItem(STORAGE_KEY, state);

/** The `state` of an SSO logout this tab started and has not landed from. */
export const readSsoLogoutState = (): string | null =>
  sessionStorage.getItem(STORAGE_KEY);

export const clearSsoLogoutState = (): void =>
  sessionStorage.removeItem(STORAGE_KEY);
