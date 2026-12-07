import { createHash } from 'node:crypto';
import type { Express, Request, Response } from 'express';
import { checkPassword, findByProfile } from '@openpeepshq/core/accounts';
import { findProfile } from '@openpeepshq/core/profiles';
import { getSharedConnection } from '@openpeepshq/core/redis';
import {
  ATPROTO_ACCESS_SCOPE,
  atprotoJwks,
  createAtprotoTokens,
  loadLocalAtprotoIdentity,
  randomOauthCode,
  verifyAtprotoRefresh,
} from '@openpeepshq/core/atproto';
import { config } from '@openpeepshq/core/config';
import { invalidRequest } from './errors';
import { requireDpopOnToken } from './auth';

const CODE_TTL_SEC = 300;

type OauthClient = {
  clientId: string;
  redirectUris: string[];
};

type AuthCode = {
  profileId: string;
  did: string;
  redirectUri: string;
  codeChallenge?: string;
};

const codeKey = (code: string) => `atproto:oauth:code:${code}`;

const storeCode = async (code: string, value: AuthCode) => {
  const redis = await getSharedConnection();
  await redis.set(codeKey(code), JSON.stringify(value), { EX: CODE_TTL_SEC });
};

const takeCode = async (code: string): Promise<AuthCode | null> => {
  const redis = await getSharedConnection();
  const raw = await redis.get(codeKey(code));
  if (!raw) return null;
  await redis.del(codeKey(code));
  return JSON.parse(raw) as AuthCode;
};

const verifyChallenge = (verifier: string | undefined, challenge?: string) => {
  // PKCE S256 is required: every client this server issues tokens for is
  // public, because `token_endpoint_auth_methods_supported` is `["none"]`
  // (RFC 6749 §2.1) — there is no confidential-client channel that the RFC
  // would exempt from PKCE. A stored challenge must match the presented
  // verifier. `challenge` is always present for codes this server stored —
  // authorize rejects requests without one.
  if (!challenge || !verifier) return false;
  const digest = createHash('sha256').update(verifier).digest();
  return Buffer.from(digest).toString('base64url') === challenge;
};

/**
 * Exact-match `redirect_uri` validation against the registered client,
 * enforced before the login form renders and again at token exchange. A
 * non-empty string from an unregistered client is an open redirect with an
 * authorization code attached, so the check is exact (no prefix, no suffix,
 * no scheme downgrade).
 */
const registeredRedirectUri = (
  clientId: string | undefined,
  redirectUri: string | undefined,
  clients: OauthClient[],
): boolean => {
  if (!clientId || !redirectUri) return false;
  const client = clients.find((entry) => entry.clientId === clientId);
  if (!client) return false;
  return client.redirectUris.includes(redirectUri);
};

const authorizeParams = (req: Request) => ({
  clientId: req.query.client_id ? String(req.query.client_id) : undefined,
  redirectUri: req.query.redirect_uri
    ? String(req.query.redirect_uri)
    : undefined,
  state: req.query.state ? String(req.query.state) : undefined,
  challenge: req.query.code_challenge
    ? String(req.query.code_challenge)
    : undefined,
});

/** Shared authorize validation. Returns an error message or undefined. */
const validateAuthorize = (
  req: Request,
  clients: OauthClient[],
): string | undefined => {
  const { clientId, redirectUri, challenge } = authorizeParams(req);
  if (!clientId || !redirectUri) return 'redirect_uri required';
  if (!registeredRedirectUri(clientId, redirectUri, clients)) {
    return 'redirect_uri not registered for client';
  }
  // PKCE is required for public clients, and every client here is public:
  // `token_endpoint_auth_methods_supported` is `["none"]` (RFC 6749 §2.1), so
  // no confidential-client exemption exists — a challenge must accompany the
  // authorization request.
  if (!challenge) return 'code_challenge required';
  return undefined;
};

const loginForm = (query: string, error?: string) => `<!doctype html>
<html><body>
<h1>Login</h1>
${error ? `<p>${error}</p>` : ''}
<form method="post" action="/oauth/authorize${query}">
<label>Handle <input name="identifier" required /></label>
<label>Password <input name="password" type="password" required /></label>
<button type="submit">Sign In</button>
</form>
</body></html>`;

const authenticateIdentifier = async (identifier: string, password: string) => {
  const identity = await loadLocalAtprotoIdentity(identifier);
  if (!identity) return null;
  const profile = await findProfile(identity.id);
  if (!profile) return null;
  const accounts = await findByProfile(profile);
  const account = accounts[0];
  if (!account) return null;
  if (!(await checkPassword(account, password))) return null;
  return identity;
};

export const mountOauth = (app: Express) => {
  app.get('/oauth/authorize', async (req, res) => {
    const clients = (await config()).atproto.oauthClients;
    const error = validateAuthorize(req, clients);
    if (error) {
      invalidRequest(res, error);
      return;
    }
    res.type('html').send(loginForm(queryString(req)));
  });

  app.post('/oauth/authorize', async (req, res) => {
    const clients = (await config()).atproto.oauthClients;
    const validationError = validateAuthorize(req, clients);
    if (validationError) {
      invalidRequest(res, validationError);
      return;
    }
    const { redirectUri, state, challenge } = authorizeParams(req);
    const identifier = String(req.body?.identifier ?? '');
    const password = String(req.body?.password ?? '');
    const identity = await authenticateIdentifier(identifier, password);
    if (!identity) {
      res
        .status(401)
        .type('html')
        .send(loginForm(queryString(req), 'Invalid credentials'));
      return;
    }
    const code = randomOauthCode();
    await storeCode(code, {
      profileId: identity.id,
      did: identity.did,
      redirectUri: redirectUri!,
      codeChallenge: challenge,
    });
    const url = new URL(redirectUri!);
    url.searchParams.set('code', code);
    if (state) url.searchParams.set('state', state);
    res.redirect(url.toString());
  });

  app.post('/oauth/token', async (req, res) => {
    const grant = String(req.body?.grant_type ?? '');
    const jkt = await requireDpopOnToken(req, res);
    if (!jkt) return;
    if (grant === 'refresh_token') {
      const claims = await verifyAtprotoRefresh(
        String(req.body?.refresh_token ?? ''),
      );
      if (!claims) {
        invalidRequest(res, 'Invalid refresh token');
        return;
      }
      // The refresh binding is preserved: a DPoP-bound refresh token may only
      // be exchanged with a proof from the SAME key, and the new access token
      // keeps that binding.
      if (claims.jkt && claims.jkt !== jkt) {
        invalidRequest(res, 'DPoP key mismatch');
        return;
      }
      writeTokenResponse(
        res,
        await createAtprotoTokens({ ...claims, jkt: claims.jkt ?? jkt }),
      );
      return;
    }
    if (grant !== 'authorization_code') {
      invalidRequest(res, 'Unsupported grant_type');
      return;
    }
    const stored = await takeCode(String(req.body?.code ?? ''));
    if (!stored) {
      invalidRequest(res, 'Invalid code');
      return;
    }
    if (stored.redirectUri !== String(req.body?.redirect_uri ?? '')) {
      invalidRequest(res, 'redirect_uri mismatch');
      return;
    }
    if (!verifyChallenge(req.body?.code_verifier, stored.codeChallenge)) {
      invalidRequest(res, 'PKCE failed');
      return;
    }
    writeTokenResponse(
      res,
      await createAtprotoTokens({
        did: stored.did,
        profileId: stored.profileId,
        // Signed with the internal AT wire scope — the same single-scope
        // vocabulary the token response and the metadata expose (see
        // `writeTokenResponse`), so clients see one value in all places.
        scope: ATPROTO_ACCESS_SCOPE,
        jkt,
      }),
    );
  });

  app.get('/oauth/jwks', async (_req, res) => {
    res.json({ keys: await atprotoJwks() });
  });
};

const queryString = (req: Request) => {
  const url = req.originalUrl;
  const idx = url.indexOf('?');
  return idx >= 0 ? url.slice(idx) : '';
};

const writeTokenResponse = (
  res: Response,
  tokens: { accessJwt: string; refreshJwt: string },
) => {
  res.json({
    access_token: tokens.accessJwt,
    refresh_token: tokens.refreshJwt,
    token_type: 'DPoP',
    expires_in: 7200,
    // Same single scope vocabulary as the signed token and the
    // oauth-authorization-server metadata.
    scope: ATPROTO_ACCESS_SCOPE,
  });
};
