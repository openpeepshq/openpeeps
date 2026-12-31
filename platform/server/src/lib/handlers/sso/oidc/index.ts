import { createHash, randomBytes } from 'node:crypto';
import type { JWTVerifyGetKey } from 'jose';

import {
  clampProfileDisplayName,
  discordAvatarUrl,
  githubEmailsUrl,
  parseOAuthTokenBody,
  pickOAuthEmail,
  ssoOidcKind,
} from '@openpeepshq/common/lib';
import { z } from '#lib/endpoint';
import {
  findNewFreeHandle,
  createProfile,
  listProfilesByAccount,
} from '@openpeepshq/core/profiles';
import { createAccount, findAccountByEmail } from '@openpeepshq/core/accounts';
import type {
  CoreConfig,
  ProfileData,
  ProfileWithMeta,
} from '@openpeepshq/common/types';
import { config } from '@openpeepshq/core/config';
import { logger } from '@openpeepshq/core/log';
import { serverRootUrl } from '@openpeepshq/core/server';
import {
  createSignedProfileAccessToken,
  revokeAccessToken,
  revokeSsoSessions,
} from '@openpeepshq/core/accessTokens';
import { jwtUtil } from '@openpeepshq/core/jwt';
import { getSharedConnection } from '@openpeepshq/core/redis';
import { uuidv4 } from 'uuidv7';

const log = logger('server:sso:oidc');

interface PkceState {
  codeVerifier: string;
  returnTo?: string;
}

export interface OidcCallbackResult {
  success: boolean;
  token: string;
  error?: string;
  redirectState?: string;
  redirectUrl?: string;
}

export interface OidcLogoutResult {
  ok: boolean;
  revoked: boolean;
  error?: string;
}

const PKCE_STATES_KEY = 'sso:oidc:states';
const PKCE_STATE_TTL = 300;

const base64urlEncode = (buffer: Buffer): string =>
  buffer
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=/g, '');

const extractProfileDataFromOidc = async (
  claims: Record<string, unknown>,
  oidcConfig: CoreConfig['sso']['oidc'][number],
  email: string,
): Promise<ProfileData> => {
  const handleKey = oidcConfig.claimMapping?.handle || 'preferred_username';
  let handleSeed = (claims[handleKey] as string) || email.split('@')[0];

  if (handleSeed.includes('${')) {
    handleSeed = email.split('@')[0];
  }

  const handle = await findNewFreeHandle(handleSeed);

  const mappedAvatar = oidcConfig.claimMapping?.avatar
    ? (claims[oidcConfig.claimMapping.avatar] as string | undefined)
    : undefined;
  const avatar =
    ssoOidcKind(oidcConfig) === 'discord'
      ? discordAvatarUrl(claims)
      : mappedAvatar;

  const displayNameKey = oidcConfig.claimMapping?.displayName || 'name';
  let displayName = claims[displayNameKey] as string | undefined;
  if (displayName?.includes('${')) {
    displayName = undefined;
  }

  return {
    handle,
    avatar,
    displayName: clampProfileDisplayName(displayName),
    type: 'local',
  };
};

const extractEmail = (
  claims: Record<string, unknown>,
  oidcConfig: CoreConfig['sso']['oidc'][number],
): string | undefined => {
  const key = oidcConfig.claimMapping?.email || 'email';
  return claims[key] as string | undefined;
};

const stringClaim = (
  claims: Record<string, unknown>,
  key: string,
): string | undefined => {
  const value = claims[key];
  return typeof value === 'string' && value ? value : undefined;
};

const fetchToken = async (
  oidcConfig: CoreConfig['sso']['oidc'][number],
  authorizationCode: string,
  redirectUri: string,
  codeVerifier: string,
): Promise<Record<string, unknown>> => {
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code: authorizationCode,
    redirect_uri: redirectUri,
    client_id: oidcConfig.clientId,
    code_verifier: codeVerifier,
  });

  if (oidcConfig.clientSecret) {
    body.set('client_secret', oidcConfig.clientSecret);
  }

  const tokenResponse = await fetch(oidcConfig.tokenUrl, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': 'OpenPeeps',
    },
    body: body.toString(),
  });

  const responseBody = await tokenResponse.text();
  if (!tokenResponse.ok) {
    log.error(
      { status: tokenResponse.status, body: responseBody },
      'OIDC token exchange failed',
    );
    throw new Error(
      `OIDC token exchange failed: ${tokenResponse.status} ${responseBody}`,
    );
  }

  return parseOAuthTokenBody(
    responseBody,
    tokenResponse.headers.get('content-type'),
  );
};

// Kept per URL so jose's key cache and fetch cooldown apply: the back-channel
// endpoint is public, and each forged token would otherwise cause a request to
// the provider.
const jwksByUri = new Map<string, JWTVerifyGetKey>();

const jwksFor = async (uri: string): Promise<JWTVerifyGetKey> => {
  const { createRemoteJWKSet } = await import('jose');
  const jwks = jwksByUri.get(uri) ?? createRemoteJWKSet(new URL(uri));
  jwksByUri.set(uri, jwks);
  return jwks;
};

const verifyAndDecodeToken = async (
  oidcConfig: CoreConfig['sso']['oidc'][number],
  idToken: string,
): Promise<Record<string, unknown>> => {
  if (!oidcConfig.jwksUri) {
    const { decodeJwt } = await import('jose');
    return decodeJwt(idToken) as Record<string, unknown>;
  }

  const { jwtVerify } = await import('jose');
  const { payload } = await jwtVerify(
    idToken,
    await jwksFor(oidcConfig.jwksUri),
  );
  return payload as Record<string, unknown>;
};

const fetchUserinfo = async (
  oidcConfig: CoreConfig['sso']['oidc'][number],
  accessToken: string,
): Promise<Record<string, unknown>> => {
  const response = await fetch(oidcConfig.userinfoUrl, {
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${accessToken}`,
      'User-Agent': 'OpenPeeps',
    },
  });

  if (!response.ok) {
    log.warn('Userinfo endpoint failed, using token claims only');
    return {};
  }

  return (await response.json()) as Record<string, unknown>;
};

const fetchEmails = async (
  emailsUrl: string,
  accessToken: string,
): Promise<unknown> => {
  const response = await fetch(emailsUrl, {
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${accessToken}`,
      'User-Agent': 'OpenPeeps',
    },
  });
  if (!response.ok) {
    log.warn({ status: response.status }, 'SSO emails endpoint failed');
    return undefined;
  }
  return response.json();
};

const getRedirectUri = async (providerId: string): Promise<string> => {
  const origin = await serverRootUrl();
  return `${origin}/api/openpeeps/core/v1/sso/oidc/${providerId}/callback`;
};

// ============================================================
// GET /sso/oidc/:id/authorize -- Initiate OIDC flow
// ============================================================
export const authorize = async (
  providerId: string,
  params: Record<string, string>,
): Promise<URL> => {
  const appConfig = await config();
  const provider = appConfig.sso.oidc.find((p) => p.id === providerId);

  if (!provider) {
    const available =
      appConfig.sso.oidc.map((p) => p.id).join(', ') || '(none configured)';
    throw new Error(
      `OIDC provider "${providerId}" not found. Available: ${available}`,
    );
  }

  const codeVerifier = base64urlEncode(randomBytes(32));
  const codeChallenge = base64urlEncode(
    createHash('sha256').update(codeVerifier).digest(),
  );

  // Use an opaque random state ID so that OIDC providers (e.g. WordPress)
  // cannot mangle it. Store codeVerifier + returnTo in Redis keyed by this ID.
  const stateId = base64urlEncode(randomBytes(16));
  const returnTo = params['returnTo'] || '/feeds/local';
  const redirectUri = await getRedirectUri(provider.id);

  const paramsToAuth = new URLSearchParams({
    response_type: 'code',
    client_id: provider.clientId,
    redirect_uri: redirectUri,
    scope: provider.scope || 'openid email profile',
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
    state: stateId,
  });

  await (
    await getSharedConnection()
  ).setEx(
    `${PKCE_STATES_KEY}:${stateId}`,
    PKCE_STATE_TTL,
    JSON.stringify({ codeVerifier, returnTo }),
  );

  const authUrl = new URL(provider.authorizationUrl);
  paramsToAuth.forEach((value, key) => authUrl.searchParams.set(key, value));

  return authUrl;
};

// ============================================================
// GET /sso/oidc/:id/callback -- Handle OIDC callback
// ============================================================
export const callback = async (
  providerId: string,
  queryParams: Record<string, string>,
): Promise<OidcCallbackResult> => {
  const { code, state } = queryParams;
  log.debug({ code, state: state?.substring(0, 50) }, 'OIDC callback params');

  if (queryParams.error) {
    const desc = queryParams.error_description || '';
    throw new Error(
      `OIDC authorization error: ${queryParams.error}${desc ? `: ${desc}` : ''}`,
    );
  }

  if (!code || !state) {
    throw new Error(
      `Missing authorization code or state parameter. code=${!!code}, state=${!!state}`,
    );
  }

  const appConfig = await config();
  const provider = appConfig.sso.oidc.find((p) => p.id === providerId);

  if (!provider) {
    throw new Error(`OIDC provider "${providerId}" not found`);
  }

  // Look up PKCE state from Redis using the opaque state ID
  const conn = await getSharedConnection();
  const stateId = decodeURIComponent(state);
  const stateKey = `${PKCE_STATES_KEY}:${stateId}`;
  const storedData = await conn.get(stateKey);

  if (!storedData) {
    log.error(
      { stateId: stateId.substring(0, 40) },
      'PKCE state not found in Redis (expired or already used)',
    );
    throw new Error('PKCE code verifier mismatch or state already used');
  }

  // Delete immediately to prevent replay
  await conn.del(stateKey);

  let pkceState: PkceState;
  try {
    pkceState = JSON.parse(storedData) as PkceState;
  } catch {
    throw new Error('Corrupted PKCE state in Redis');
  }

  if (!pkceState.codeVerifier) {
    throw new Error('PKCE state missing code verifier');
  }

  const tokenData = await fetchToken(
    provider,
    code,
    await getRedirectUri(provider.id),
    pkceState.codeVerifier,
  );

  const idToken = tokenData.id_token as string | undefined;
  let claims: Record<string, unknown> = {};
  if (idToken) {
    try {
      claims = await verifyAndDecodeToken(provider, idToken);
    } catch (err) {
      log.error(
        { error: err },
        'JWT verification failed, using raw token claims',
      );
      const { decodeJwt } = await import('jose');
      claims = decodeJwt(idToken) as Record<string, unknown>;
    }
  }

  const ssoSession = {
    ssoProvider: providerId,
    ssoSubject: stringClaim(claims, 'sub'),
    ssoSessionId: stringClaim(claims, 'sid'),
  };

  const accessToken = tokenData.access_token as string | undefined;
  if (accessToken && provider.userinfoUrl) {
    const userinfoData = await fetchUserinfo(provider, accessToken);
    log.info({ userinfo: JSON.stringify(userinfoData) }, 'OIDC userinfo');
    claims = { ...claims, ...userinfoData };
  }

  log.info(
    {
      claims: JSON.stringify(claims),
      accessToken: accessToken?.substring(0, 20),
    },
    'OIDC resolved claims',
  );

  let email = extractEmail(claims, provider);
  const emailsUrl = githubEmailsUrl(provider);
  if (
    (!email || !z.string().email().safeParse(email).success) &&
    accessToken &&
    emailsUrl
  ) {
    const fromEmails = pickOAuthEmail(
      await fetchEmails(emailsUrl, accessToken),
    );
    if (fromEmails) {
      const emailKey = provider.claimMapping?.email || 'email';
      claims = { ...claims, [emailKey]: fromEmails };
      email = fromEmails;
    }
  }

  // Fallback: construct email from username/sub + issuer domain if no email claim
  if (!email || !z.string().email().safeParse(email).success) {
    const username = (claims.preferred_username ||
      claims.username ||
      claims.nickname ||
      claims.sub) as string | undefined;
    const issuer = claims.iss as string | undefined;
    if (username && issuer) {
      try {
        const issuerDomain = new URL(issuer).hostname;
        email = `${username}@${issuerDomain}`;
        log.info(
          { email },
          'OIDC: constructed fallback email from username + issuer domain',
        );
      } catch {
        // issuer not a valid URL
      }
    }
    if (!email || !/^[^@\s]+@[^@\s]+$/.test(email)) {
      throw new Error('Could not extract valid email from OIDC claims');
    }
  }

  const normalizedEmail = email.toLowerCase();
  const existingAccount = await findAccountByEmail(normalizedEmail);

  if (existingAccount) {
    let profile: ProfileWithMeta | undefined = (
      await listProfilesByAccount(existingAccount)
    )[0];

    if (!profile) {
      profile = await createProfile(
        await extractProfileDataFromOidc(claims, provider, normalizedEmail),
        existingAccount,
      );
    }

    const token = await createSignedProfileAccessToken({
      account: existingAccount,
      profile,
      name: 'sso:oidc',
      expirationTime: '1w',
      ...ssoSession,
    }).then((at) => at.signedToken);

    if (!token) {
      throw new Error('Failed to create SSO access token');
    }

    return { success: true, token };
  }

  const approvalRequired = provider.approvalRequired ?? false;

  if (approvalRequired) {
    const redirectState = Buffer.from(
      JSON.stringify({ ...pkceState, pendingEmail: normalizedEmail }),
    ).toString('base64');
    return {
      success: false,
      token: '',
      error: `Account pending review. A new account for ${normalizedEmail} requires administrator approval.`,
      redirectState,
      redirectUrl: `${await serverRootUrl()}/auth/sso/oidc/pending?provider=${providerId}&state=${redirectState}`,
    };
  }

  const { account, profile } = await createAccount({
    email: normalizedEmail,
    password: uuidv4(),
    emailValidated: true,
    profile: await extractProfileDataFromOidc(
      claims,
      provider,
      normalizedEmail,
    ),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any);

  const token = await createSignedProfileAccessToken({
    account,
    profile,
    name: 'sso:oidc',
    expirationTime: '1w',
    ...ssoSession,
  }).then((at) => at.signedToken);

  if (!token) {
    throw new Error('Failed to create access token for new account');
  }

  return { success: true, token };
};

// ============================================================
// OIDC front-channel logout (RP-initiated)
// ============================================================

// The presented session token is an OpenPeeps profile JWT; its `jti` is the
// access-token row id, so revoking by `jti` ends the local session.
const jtiOf = async (token: string): Promise<string | undefined> => {
  const jwt = await jwtUtil();
  const verified = await jwt.verify(token);
  const jti = verified?.payload?.jti;
  return typeof jti === 'string' ? jti : undefined;
};

/**
 * Logout callback for SSO OIDC providers: ends the local OpenPeeps session
 * that presents the given access token (by revoking it). Called by the client
 * right before it is redirected to the provider's `endSessionUrl`, so the
 * browser can return here with the local credentials still available.
 */
export const logout = async (
  providerId: string,
  token?: string,
): Promise<OidcLogoutResult> => {
  const appConfig = await config();
  const provider = appConfig.sso.oidc.find((p) => p.id === providerId);
  if (!provider) {
    const available =
      appConfig.sso.oidc.map((p) => p.id).join(', ') || '(none configured)';
    return {
      ok: false,
      revoked: false,
      error: `OIDC provider "${providerId}" not found. Available: ${available}`,
    };
  }

  // No token (or a token without a resolvable `jti`) means nothing to revoke,
  // but the provider still exists, so this reports `ok: true, revoked: false`
  // rather than the `ok: false` provider-not-found case — callers can use it
  // to check provider existence without presenting a token.
  let revoked = false;
  if (token) {
    const jti = await jtiOf(token).catch(() => undefined);
    if (jti) {
      try {
        await revokeAccessToken(jti);
        revoked = true;
      } catch (err) {
        log.warn({ error: err }, 'OIDC logout: failed to revoke access token');
      }
    }
  }

  return { ok: true, revoked };
};

/**
 * Builds the upstream provider's front-channel logout URL (its
 * `end_session_endpoint`) with `post_logout_redirect_uri` pointing back at the
 * client's post-logout route. Returns `undefined` when the provider does not
 * exist, or exists but has no `endSessionUrl` configured — in either case the
 * caller should fall back to a local-only logout.
 */
export const initiateLogout = async (
  providerId: string,
  postLogoutRedirectUri?: string,
  state?: string,
): Promise<URL | undefined> => {
  const appConfig = await config();
  const provider = appConfig.sso.oidc.find((p) => p.id === providerId);
  if (!provider?.endSessionUrl) return undefined;

  const url = new URL(provider.endSessionUrl);
  // Without an `id_token_hint`, providers such as Keycloak only accept a
  // redirect target when `client_id` says whose registration to check.
  url.searchParams.set('client_id', provider.clientId);
  if (postLogoutRedirectUri) {
    url.searchParams.set('post_logout_redirect_uri', postLogoutRedirectUri);
  }
  if (state) {
    url.searchParams.set('state', state);
  }
  return url;
};

// ============================================================
// OIDC back-channel logout
// ============================================================

const BACKCHANNEL_LOGOUT_EVENT =
  'http://schemas.openid.net/event/backchannel-logout';

/**
 * Checks a logout token as OpenID Connect Back-Channel Logout 1.0 requires.
 * `iss` is not compared because the provider config has no issuer; the
 * provider's own keys and the audience tie the token to it. The age limit
 * stops an old token from ending later sessions.
 */
const verifyLogoutToken = async (
  provider: CoreConfig['sso']['oidc'][number],
  token: string,
): Promise<{ sub?: string; sid?: string }> => {
  if (!provider.jwksUri) {
    throw new Error('the provider has no JWKS URL');
  }
  const { jwtVerify } = await import('jose');
  const { payload } = await jwtVerify(token, await jwksFor(provider.jwksUri), {
    audience: provider.clientId,
    maxTokenAge: '5m',
    clockTolerance: '1m',
  });
  const events = payload.events as Record<string, unknown> | undefined;
  if (!events?.[BACKCHANNEL_LOGOUT_EVENT]) {
    throw new Error('not a back-channel logout token');
  }
  // The spec forbids `nonce` so that an `id_token` cannot pass as one.
  if ('nonce' in payload) {
    throw new Error('a logout token must not have a nonce');
  }
  const subject = {
    sub: stringClaim(payload, 'sub'),
    sid: stringClaim(payload, 'sid'),
  };
  if (!subject.sub && !subject.sid) {
    throw new Error('the logout token names no session');
  }
  return subject;
};

export type BackchannelLogoutResult =
  | 'ok'
  | 'unknown-provider'
  | 'invalid-token';

/** Ends the sessions named by a logout token the provider sent us. */
export const backchannelLogout = async (
  providerId: string,
  logoutToken: string,
): Promise<BackchannelLogoutResult> => {
  const provider = (await config()).sso.oidc.find((p) => p.id === providerId);
  if (!provider) return 'unknown-provider';

  const subject = await verifyLogoutToken(provider, logoutToken).catch(
    (error) => {
      log.warn({ error, providerId }, 'OIDC back-channel logout rejected');
      return undefined;
    },
  );
  if (!subject) return 'invalid-token';

  const revoked = await revokeSsoSessions(providerId, subject);
  log.info({ providerId, revoked }, 'OIDC back-channel logout');
  return 'ok';
};
