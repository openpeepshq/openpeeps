import { createHash } from 'node:crypto';
import { promisify } from 'node:util';
import type { Server } from 'node:http';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import {
  SignJWT,
  exportJWK,
  generateKeyPair,
  type JWK,
  type JWTHeaderParameters,
} from 'jose';

vi.mock('@openpeepshq/core/atproto', () => ({
  ATPROTO_ACCESS_SCOPE: 'com.atproto.access',
  atprotoJwks: vi.fn(),
  createAtprotoTokens: vi.fn(),
  loadLocalAtprotoIdentity: vi.fn(),
  randomOauthCode: vi.fn(() => 'code-1'),
  verifyAtprotoRefresh: vi.fn(),
  // Consumed by the real `./auth` (requireDpopOnToken → verifyDpop).
  dpopThumbprint: async (jwk: JWK) =>
    (await import('jose')).calculateJwkThumbprint(jwk),
}));

vi.mock('@openpeepshq/core/accounts', () => ({
  checkPassword: vi.fn(),
  findByProfile: vi.fn(),
}));

vi.mock('@openpeepshq/core/profiles', () => ({
  findProfile: vi.fn(),
}));

vi.mock('@openpeepshq/core/redis', () => ({
  getSharedConnection: vi.fn(),
}));

vi.mock('@openpeepshq/core/config', () => ({
  config: vi.fn(),
}));

import { getSharedConnection } from '@openpeepshq/core/redis';
import { config } from '@openpeepshq/core/config';
import {
  createAtprotoTokens,
  verifyAtprotoRefresh,
  atprotoJwks,
} from '@openpeepshq/core/atproto';
import { mountOauth } from './oauth';

const ACTIVE_JWK = {
  kty: 'OKP',
  crv: 'Ed25519',
  x: 'actXactXactXactXactXactXactXactXactXactXa',
  use: 'sig',
  alg: 'EdDSA',
};
const PREV_JWK = {
  kty: 'OKP',
  crv: 'Ed25519',
  x: 'prvXprvXprvXprvXprvXprvXprvXprvXprvXprvXprv',
  use: 'sig',
  alg: 'EdDSA',
};

const CLIENT_ID = 'openpeeps-mobile';
const REDIRECT = 'http://client.example/cb';

const s256 = (verifier: string) =>
  createHash('sha256').update(verifier).digest('base64url');

const mockConfig = vi.mocked(config);
const mockStore = new Map<string, string>();
const mockRedis = () => {
  mockStore.clear();
  vi.mocked(getSharedConnection).mockResolvedValue({
    set: vi.fn(async (key: string, value: string) => {
      mockStore.set(key, value);
      return 'OK';
    }),
    get: vi.fn(async (key: string) => mockStore.get(key) ?? null),
    del: vi.fn(async (key: string) => {
      mockStore.delete(key);
    }),
  } as never);
};

const BASE_URL = 'http://127.0.0.1:PORT';
const makeProof = async (opts: {
  secretKey: CryptoKey;
  jwk: JWK;
  htu?: string;
  jti?: string;
}) => {
  const header: JWTHeaderParameters = {
    alg: 'ES256',
    typ: 'dpop+jwt',
    jwk: opts.jwk,
  };
  return new SignJWT({
    iat: Math.floor(Date.now() / 1000),
    htm: 'POST',
    htu: opts.htu ?? `${BASE_URL}/oauth/token`,
    jti: opts.jti ?? `oauth-${Math.random().toString(36).slice(2)}`,
  })
    .setProtectedHeader(header)
    .sign(opts.secretKey);
};

const closeServer = (server: Server) => {
  server.closeAllConnections?.();
  return promisify(server.close.bind(server))();
};

describe('atproto oauth (server-side hardening)', () => {
  let secretKey: CryptoKey;
  let jwk: JWK;

  beforeEach(async () => {
    const pair = await generateKeyPair('ES256');
    secretKey = pair.privateKey as CryptoKey;
    jwk = (await exportJWK(pair.publicKey)) as JWK;
    mockRedis();
    mockConfig.mockResolvedValue({
      atproto: {
        handleDomain: 'community.example',
        oauthClients: [{ clientId: CLIENT_ID, redirectUris: [REDIRECT] }],
      },
    } as never);
    vi.mocked(createAtprotoTokens).mockResolvedValue({
      accessJwt: 'access-jwt',
      refreshJwt: 'refresh-jwt',
    });
    vi.mocked(atprotoJwks).mockResolvedValue([ACTIVE_JWK, PREV_JWK]);
  });

  const app = () => {
    const a = express();
    a.use(express.json());
    a.use(express.urlencoded({ extended: true }));
    mountOauth(a);
    return a;
  };

  const fetchOn = async (
    a: express.Express,
    init: {
      method?: string;
      path: string;
      body?: string;
      headers?: Record<string, string>;
    },
  ) => {
    const server = a.listen(0);
    const address = server.address();
    if (!address || typeof address === 'string') {
      server.close();
      throw new Error('no port');
    }
    const port = address.port;
    try {
      const response = await fetch(`http://127.0.0.1:${port}${init.path}`, {
        method: init.method,
        body: init.body,
        headers: init.headers,
      });
      return {
        status: response.status,
        body: await response.json().catch(() => null),
      };
    } finally {
      await closeServer(server);
    }
  };

  it('rejects an unregistered redirect_uri (400 before the login form renders)', async () => {
    const res = await fetchOn(app(), {
      method: 'GET',
      path: `/oauth/authorize?client_id=${CLIENT_ID}&redirect_uri=http%3A%2F%2Fevil.example%2Fsteal`,
    });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      error: 'InvalidRequest',
      message: 'redirect_uri not registered for client',
    });
  });

  it('rejects a redirect_uri that differs from the registered one by a path suffix', async () => {
    const res = await fetchOn(app(), {
      method: 'GET',
      path: `/oauth/authorize?client_id=${CLIENT_ID}&redirect_uri=${encodeURIComponent(
        `${REDIRECT}/suffix`,
      )}`,
    });
    expect(res.status).toBe(400);
    expect(res.body?.message).toBe('redirect_uri not registered for client');
  });

  it('rejects an authorization request without a code_challenge (PKCE required)', async () => {
    const res = await fetchOn(app(), {
      method: 'GET',
      path: `/oauth/authorize?client_id=${CLIENT_ID}&redirect_uri=${encodeURIComponent(REDIRECT)}`,
    });
    expect(res.status).toBe(400);
    expect(res.body?.message).toBe('code_challenge required');
  });

  it('exchanges a code with PKCE S256 (200, DPoP token type, 7200s expiry)', async () => {
    // Seed the code exactly as mountOauth's authorize handler stores it.
    mockStore.set(
      'atproto:oauth:code:code-1',
      JSON.stringify({
        profileId: 'p1',
        did: 'did:web:community.example:atproto:users:alice',
        redirectUri: REDIRECT,
        codeChallenge: s256('verifier-1'),
      }),
    );
    const server = app().listen(0);
    const address = server.address();
    if (!address || typeof address === 'string') {
      server.close();
      throw new Error('no port');
    }
    try {
      const proof = await makeProof({
        secretKey,
        jwk,
        htu: `http://127.0.0.1:${address.port}/oauth/token`,
        jti: 'oauth-pkce-jti',
      });
      const response = await fetch(
        `http://127.0.0.1:${address.port}/oauth/token`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', dpop: proof },
          body: JSON.stringify({
            grant_type: 'authorization_code',
            code: 'code-1',
            redirect_uri: REDIRECT,
            code_verifier: 'verifier-1',
          }),
        },
      );
      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body).toMatchObject({
        access_token: 'access-jwt',
        refresh_token: 'refresh-jwt',
        token_type: 'DPoP',
        expires_in: 7200,
      });
      expect(createAtprotoTokens).toHaveBeenCalledWith(
        expect.objectContaining({
          did: 'did:web:community.example:atproto:users:alice',
          profileId: 'p1',
        }),
      );
    } finally {
      await closeServer(server);
    }
  });

  it('rejects a reused code (second exchange 400)', async () => {
    mockStore.set(
      'atproto:oauth:code:code-reuse',
      JSON.stringify({
        profileId: 'p1',
        did: 'did:web:community.example:atproto:users:alice',
        redirectUri: REDIRECT,
        codeChallenge: s256('v-1'),
      }),
    );
    const server = app().listen(0);
    const address = server.address();
    if (!address || typeof address === 'string') {
      server.close();
      throw new Error('no port');
    }
    try {
      const port = address.port;
      const tokenReq = async (jti: string) =>
        fetch(`http://127.0.0.1:${port}/oauth/token`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            dpop: await makeProof({
              secretKey,
              jwk,
              htu: `http://127.0.0.1:${port}/oauth/token`,
              jti,
            }),
          },
          body: JSON.stringify({
            grant_type: 'authorization_code',
            code: 'code-reuse',
            redirect_uri: REDIRECT,
            code_verifier: 'v-1',
          }),
        });
      const first = await tokenReq('reuse-1');
      expect(first.status).toBe(200);
      const second = await tokenReq('reuse-2');
      expect(second.status).toBe(400);
      expect(await second.json()).toMatchObject({ error: 'InvalidRequest' });
    } finally {
      await closeServer(server);
    }
  });

  it('rejects a wrong code_verifier (400)', async () => {
    mockStore.set(
      'atproto:oauth:code:code-v',
      JSON.stringify({
        profileId: 'p1',
        did: 'did:web:community.example:atproto:users:alice',
        redirectUri: REDIRECT,
        codeChallenge: s256('correct-verifier'),
      }),
    );
    const server = app().listen(0);
    const address = server.address();
    if (!address || typeof address === 'string') {
      server.close();
      throw new Error('no port');
    }
    try {
      const response = await fetch(
        `http://127.0.0.1:${address.port}/oauth/token`,
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            dpop: await makeProof({
              secretKey,
              jwk,
              htu: `http://127.0.0.1:${address.port}/oauth/token`,
              jti: 'oauth-badverifier',
            }),
          },
          body: JSON.stringify({
            grant_type: 'authorization_code',
            code: 'code-v',
            redirect_uri: REDIRECT,
            code_verifier: 'wrong-verifier',
          }),
        },
      );
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ error: 'InvalidRequest' });
    } finally {
      await closeServer(server);
    }
  });

  it('rejects a token request without a DPoP header (400 — the header itself is missing)', async () => {
    // A MISSING `DPoP` header is a 400 on /oauth/token; a PRESENT proof that
    // fails validation is a 401 (pinned in auth.test.ts).
    const response = await fetchOn(app(), {
      method: 'POST',
      path: '/oauth/token',
      body: JSON.stringify({ grant_type: 'authorization_code', code: 'x' }),
      headers: { 'content-type': 'application/json' },
    });
    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({ message: 'DPoP header required' });
  });

  it('jwks serves the active and previous keys', async () => {
    const res = await fetchOn(app(), { method: 'GET', path: '/oauth/jwks' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ keys: [ACTIVE_JWK, PREV_JWK] });
  });

  it('rejects a refresh exchange with a mismatched DPoP key (binding preserved)', async () => {
    vi.mocked(verifyAtprotoRefresh).mockResolvedValue({
      did: 'did:web:community.example:atproto:users:alice',
      profileId: 'p1',
      scope: 'com.atproto.access',
      jkt: 'original-key-jkt',
    } as never);
    const server = app().listen(0);
    const address = server.address();
    if (!address || typeof address === 'string') {
      server.close();
      throw new Error('no port');
    }
    try {
      const proof = await makeProof({
        secretKey,
        jwk,
        htu: `http://127.0.0.1:${address.port}/oauth/token`,
        jti: 'oauth-refresh-mismatch',
      });
      const response = await fetch(
        `http://127.0.0.1:${address.port}/oauth/token`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', dpop: proof },
          body: JSON.stringify({
            grant_type: 'refresh_token',
            refresh_token: 'some-refresh',
          }),
        },
      );
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        message: 'DPoP key mismatch',
      });
    } finally {
      await closeServer(server);
    }
  });

  it('preserves cnf.jkt through the actual refresh flow (handler passes the refresh claims jkt to the new tokens)', async () => {
    // The refresh grant in oauth.ts mints from the verified refresh claims;
    // the DPoP binding check requires the proof key to match the stored jkt,
    // so pin the mock's jkt to this proof's real thumbprint.
    const expectedJkt = await (
      await import('jose')
    ).calculateJwkThumbprint(jwk);
    vi.mocked(verifyAtprotoRefresh).mockResolvedValue({
      did: 'did:web:community.example:atproto:users:alice',
      profileId: 'p1',
      scope: 'com.atproto.access',
      jkt: expectedJkt,
    } as never);
    const server = app().listen(0);
    const address = server.address();
    if (!address || typeof address === 'string') {
      server.close();
      throw new Error('no port');
    }
    try {
      const proof = await makeProof({
        secretKey,
        jwk,
        htu: `http://127.0.0.1:${address.port}/oauth/token`,
        jti: 'oauth-refresh-jkt',
      });
      const response = await fetch(
        `http://127.0.0.1:${address.port}/oauth/token`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', dpop: proof },
          body: JSON.stringify({
            grant_type: 'refresh_token',
            refresh_token: 'some-refresh',
          }),
        },
      );
      expect(response.status).toBe(200);
      // The new tokens are minted with the refresh token's jkt, not the
      // proof's — the binding survives the refresh.
      expect(createAtprotoTokens).toHaveBeenCalledWith(
        expect.objectContaining({
          profileId: 'p1',
          jkt: expectedJkt,
        }),
      );
    } finally {
      await closeServer(server);
    }
  });
});
