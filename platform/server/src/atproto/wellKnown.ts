import type { Express, Request, Response } from 'express';
import {
  buildDidDocument,
  buildInstanceDidDocument,
  handleFromAtHandle,
  loadLocalAtprotoIdentity,
} from '@openpeepshq/core/atproto';
import { config } from '@openpeepshq/core/config';
import { DPOP_SIGNING_ALGS } from './auth';

const sendJson = (res: Response, body: unknown) => {
  res.setHeader('content-type', 'application/did+ld+json');
  res.json(body);
};

export const mountWellKnown = (app: Express) => {
  app.get('/.well-known/did.json', async (_req, res) => {
    const domain = (await config()).atproto.handleDomain;
    sendJson(res, buildInstanceDidDocument(domain));
  });

  app.get('/.well-known/atproto-did', async (req, res) => {
    const domain = (await config()).atproto.handleDomain;
    const host = (req.hostname || '').toLowerCase();
    const label = handleFromAtHandle(host, domain);
    if (!label) {
      res.status(404).type('text/plain').send('Not found');
      return;
    }
    const identity = await loadLocalAtprotoIdentity(label);
    if (!identity) {
      res.status(404).type('text/plain').send('Not found');
      return;
    }
    res.type('text/plain').send(identity.did);
  });

  app.get('/atproto/users/:handle/did.json', async (req, res) => {
    const domain = (await config()).atproto.handleDomain;
    const identity = await loadLocalAtprotoIdentity(req.params.handle);
    if (!identity) {
      res.status(404).json({ error: 'NotFound', message: 'Unknown handle' });
      return;
    }
    sendJson(
      res,
      buildDidDocument({
        did: identity.did,
        handle: identity.handle,
        domain,
        publicKeyDid: identity.publicKeyDid,
      }),
    );
  });

  app.get('/.well-known/oauth-authorization-server', async (_req, res) => {
    const domain = (await config()).atproto.handleDomain;
    const issuer = `https://${domain}`;
    res.json({
      issuer,
      authorization_endpoint: `${issuer}/oauth/authorize`,
      token_endpoint: `${issuer}/oauth/token`,
      jwks_uri: `${issuer}/oauth/jwks`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      // Single scope vocabulary: the AT wire scope, used in the signed
      // tokens, the token response, and here — so clients see one value in
      // all three places (the old `['atproto', 'transition:generic']` did
      // not match either).
      scopes_supported: ['com.atproto.access'],
      // Derived from the single enforcement constant in `auth.ts` so the
      // advertised set and the enforced set cannot drift apart.
      dpop_signing_alg_values_supported: [...DPOP_SIGNING_ALGS],
    });
  });

  app.get('/.well-known/oauth-protected-resource', async (_req, res) => {
    const domain = (await config()).atproto.handleDomain;
    const issuer = `https://${domain}`;
    res.json({
      resource: issuer,
      authorization_servers: [issuer],
      // RFC 9449 §7 deviation: a protected-resource proof may omit the `ath`
      // claim (the server accepts `ath`-less proofs as a deliberate
      // compatibility deviation). WHY this is safe to ship: without `ath`, a
      // captured `ath`-less proof stays replayable across an access-token
      // rotation within the 60s `iat` window, so the deviation widens the
      // replay surface; the mitigation is the bounded freshness window plus
      // the `jti` NX+EX replay marker, which together cap the exposure. The
      // tolerance is documented and pinned in `validateAthBinding` / the
      // `ath-absent` test in `auth.test.ts` — a future change that rejects
      // `ath`-less proofs must update both and this comment.
    });
  });
};

export const hostLabel = (req: Request) => req.hostname;
