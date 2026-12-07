import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SignJWT, importJWK, type JWTPayload } from 'jose';
import nacl from 'tweetnacl';
import { uuidv7 } from 'uuidv7';
import { config } from '../config';
import {
  ATPROTO_ACCESS_SCOPE,
  ATPROTO_TOKEN_AUD,
  atprotoJwks,
  createAtprotoTokens,
  resetAtprotoJwtForTests,
  verifyAtprotoAccess,
  verifyAtprotoRefresh,
} from './sessions';

vi.mock('../config', () => ({ config: vi.fn() }));

const mockConfig = vi.mocked(config);

const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64url');

const ISSUER = 'https://community.example';

// Two independent Ed25519 keys: `active` is the signing key (seeded into
// config), `previous` is verify-only (public key in config) but the test
// keeps its private key so it can mint a token under the retired `kid`.
const activePair = nacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(7));
const prevPair = nacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(9));

const activeKid = 'active-1';
const prevKid = 'prev-1';
const activeX = b64(activePair.publicKey);
const prevX = b64(prevPair.publicKey);
const activeSeed = b64(activePair.secretKey.subarray(0, 32));
const prevPrivJwk = await importJWK({
  kty: 'OKP',
  crv: 'Ed25519',
  d: b64(prevPair.secretKey.subarray(0, 32)),
  x: prevX,
});

const atprotoConfig = {
  secrets: { jwt: 'community-secret' },
  atproto: {
    handleDomain: 'community.example',
    jwtKeys: {
      active: { kid: activeKid, privateKey: activeSeed },
      previous: [{ kid: prevKid, publicKey: prevX }],
    },
  },
};

/** Signs a token with a given kid + key the same way `signWithKey` does. */
const signToken = async (opts: {
  key: Awaited<ReturnType<typeof importJWK>>;
  kid: string;
  tokenUse?: 'refresh';
  typ?: string;
  aud?: string;
  issuer?: string;
  scope?: string;
  jkt?: string;
}) => {
  const payload: JWTPayload = {
    sub: 'did:web:community.example:atproto:users:alice',
    did: 'did:web:community.example:atproto:users:alice',
    profileId: 'p1',
    scope: opts.scope ?? ATPROTO_ACCESS_SCOPE,
    ...(opts.jkt ? { cnf: { jkt: opts.jkt } } : {}),
    ...(opts.tokenUse ? { tokenUse: opts.tokenUse } : {}),
  };
  return new SignJWT(payload)
    .setProtectedHeader({
      alg: 'EdDSA',
      typ: opts.typ ?? (opts.tokenUse ? 'refresh+jwt' : 'at+jwt'),
      kid: opts.kid,
    })
    .setIssuedAt()
    .setIssuer(opts.issuer ?? ISSUER)
    .setAudience(opts.aud ?? ATPROTO_TOKEN_AUD)
    .setExpirationTime('90d')
    .setJti(uuidv7())
    .sign(opts.key);
};

describe('atproto sessions: key rotation', () => {
  beforeEach(async () => {
    resetAtprotoJwtForTests();
    mockConfig.mockReset();
    mockConfig.mockResolvedValue(atprotoConfig as never);
  });

  it('signs with the active kid and publishes it in the JWKS', async () => {
    const tokens = await createAtprotoTokens({
      did: 'did:web:community.example:atproto:users:alice',
      profileId: 'p1',
      scope: ATPROTO_ACCESS_SCOPE,
    });
    const header = JSON.parse(
      Buffer.from(tokens.accessJwt.split('.')[0], 'base64url').toString(),
    ) as { kid?: string };
    expect(header.kid).toBe(activeKid);

    const jwks = await atprotoJwks();
    const xValues = jwks.map((key) => key.x);
    expect(xValues).toContain(activeX);
    expect(xValues).toContain(prevX);
    expect(jwks).toHaveLength(2);
  });

  it('accepts a refresh token signed by the previous kid (overlap window)', async () => {
    const token = await signToken({
      key: prevPrivJwk,
      kid: prevKid,
      tokenUse: 'refresh',
    });
    const claims = await verifyAtprotoRefresh(token);
    expect(claims?.did).toBe('did:web:community.example:atproto:users:alice');
    expect(claims?.profileId).toBe('p1');
    expect(claims?.scope).toBe(ATPROTO_ACCESS_SCOPE);
  });

  it('rejects an unknown kid', async () => {
    // A third key that is not in the active/previous set.
    const rogue = nacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(1));
    const rogueKey = await importJWK({
      kty: 'OKP',
      crv: 'Ed25519',
      d: b64(rogue.secretKey.subarray(0, 32)),
      x: b64(rogue.publicKey),
    });
    const token = await signToken({ key: rogueKey, kid: 'unknown-99' });
    expect(await verifyAtprotoAccess(token)).toBeUndefined();
  });

  it('rejects a refresh token used as an access token', async () => {
    const tokens = await createAtprotoTokens({
      did: 'did:web:community.example:atproto:users:alice',
      profileId: 'p1',
      scope: ATPROTO_ACCESS_SCOPE,
    });
    expect(await verifyAtprotoAccess(tokens.refreshJwt)).toBeUndefined();
  });

  it('rejects an access token used as a refresh token', async () => {
    const tokens = await createAtprotoTokens({
      did: 'did:web:community.example:atproto:users:alice',
      profileId: 'p1',
      scope: ATPROTO_ACCESS_SCOPE,
    });
    expect(await verifyAtprotoRefresh(tokens.accessJwt)).toBeUndefined();
  });

  it('rejects a wrong audience', async () => {
    const activeKey = await importJWK({
      kty: 'OKP',
      crv: 'Ed25519',
      x: activeX,
      d: activeSeed,
    });
    const token = await signToken({
      key: activeKey,
      kid: activeKid,
      aud: 'someone-else',
    });
    expect(await verifyAtprotoAccess(token)).toBeUndefined();
  });

  it('rejects a wrong issuer', async () => {
    const activeKey = await importJWK({
      kty: 'OKP',
      crv: 'Ed25519',
      x: activeX,
      d: activeSeed,
    });
    const token = await signToken({
      key: activeKey,
      kid: activeKid,
      issuer: 'https://evil.example',
    });
    expect(await verifyAtprotoAccess(token)).toBeUndefined();
  });

  it('preserves cnf.jkt across refresh', async () => {
    const tokens = await createAtprotoTokens({
      did: 'did:web:community.example:atproto:users:alice',
      profileId: 'p1',
      scope: ATPROTO_ACCESS_SCOPE,
      jkt: 'proof-thumbprint',
    });
    // The actual refresh flow (xrpc.ts refreshSession and the /oauth/token
    // refresh grant both do exactly this): verify the refresh token, then
    // re-mint from the verified claims — no jkt argument besides what the
    // refresh claims carried.
    const refreshed = await verifyAtprotoRefresh(tokens.refreshJwt);
    expect(refreshed?.jkt).toBe('proof-thumbprint');
    const next = await createAtprotoTokens(refreshed!);
    expect((await verifyAtprotoAccess(next.accessJwt))?.jkt).toBe(
      'proof-thumbprint',
    );
  });
});
