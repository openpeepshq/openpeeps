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
import type { Request, Response } from 'express';

vi.mock('@openpeepshq/core/atproto', () => ({
  ATPROTO_ACCESS_SCOPE: 'com.atproto.access',
  verifyAtprotoAccess: vi.fn(),
  verifyAtprotoRefresh: vi.fn(),
  createAtprotoTokens: vi.fn(),
  loadLocalAtprotoIdentity: vi.fn(),
  randomOauthCode: vi.fn(),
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

vi.mock('@openpeepshq/core/log', () => ({
  logger: vi.fn(() => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  })),
}));

import { getSharedConnection } from '@openpeepshq/core/redis';
import {
  createAtprotoTokens,
  verifyAtprotoAccess,
  type AtprotoSessionClaims,
} from '@openpeepshq/core/atproto';
import { mountOauth } from './oauth';
import {
  bearerToken,
  requireAtprotoSession,
  validateAthBinding,
  validateHtmHtu,
  validateJktBinding,
  verifyDpop,
} from './auth';

const nowSec = () => Math.floor(Date.now() / 1000);

const BASE_URL = 'http://localhost';

const makeProof = async (opts: {
  secretKey: CryptoKey;
  jwk: JWK;
  htm?: string;
  htu?: string;
  iat?: number;
  jti?: string;
  typ?: string;
  ath?: string;
}) => {
  // RFC 9449 §4.2: the proof's `htm`/`htu`/`iat`/`jti` claims live in the JWT
  // **payload**; only `alg`/`typ`/`jwk` belong in the protected header. The
  // suite mints the RFC-compliant (payload-placed) encoding by default so the
  // server's payload-reading `validateHtmHtu` is exercised end to end.
  const header: JWTHeaderParameters = {
    alg: 'ES256',
    typ: 'dpop+jwt',
    jwk: opts.jwk,
  };
  if (opts.typ !== undefined) header.typ = opts.typ;
  const payload: Record<string, unknown> = {
    iat: opts.iat ?? nowSec(),
    htm: opts.htm ?? 'GET',
    htu: opts.htu ?? `${BASE_URL}/xrpc/test`,
  };
  if (opts.jti !== undefined) payload.jti = opts.jti;
  if (opts.ath !== undefined) payload.ath = opts.ath;
  const builder = new SignJWT(payload).setProtectedHeader(header);
  return builder.sign(opts.secretKey);
};

const reqWith = (
  dpop: string | undefined,
  method = 'GET',
  url = '/xrpc/test',
  authorization?: string,
) =>
  ({
    method,
    originalUrl: url,
    protocol: 'http',
    get: (name: string) => (name === 'host' ? 'localhost' : null),
    headers: {
      ...(dpop ? { dpop } : {}),
      ...(authorization ? { authorization } : {}),
    },
  }) as unknown as Request;

/**
 * Promisified `server.close` that also terminates keep-alive sockets, so the
 * close resolves once every connection is actually gone (a bare `server.close`
 * leaves half-open sockets draining and can leak them past the test).
 */
const closeServer = (server: Server) => {
  server.closeAllConnections?.();
  return promisify(server.close.bind(server))();
};

/**
 * Serves `app` on an ephemeral port, runs one request, and always drains the
 * server in `finally` (mirrors the `fetchOn` pattern in `xrpc.test.ts`). Keeps
 * the socket lifetime deterministic even when the route handler throws.
 * `headers` may be a function of the chosen port so a proof `htu` (which must
 * carry the origin incl. port) can be built once the port is known.
 */
const fetchOn = async (
  app: express.Express,
  options: {
    method?: string;
    path: string;
    body?: string;
    headers?:
      | Record<string, string>
      | ((
          port: number,
        ) => Record<string, string> | Promise<Record<string, string>>);
  },
) => {
  const server = app.listen(0);
  const address = server.address();
  if (!address || typeof address === 'string') {
    server.close();
    throw new Error('no port');
  }
  const port = address.port;
  try {
    const headers =
      typeof options.headers === 'function'
        ? await options.headers(port)
        : options.headers;
    return await fetch(`http://127.0.0.1:${port}${options.path}`, {
      method: options.method,
      body: options.body,
      headers,
    });
  } finally {
    await closeServer(server);
  }
};

/** Signs a proof with an explicit header/payload (for "missing field" cases). */
const signRaw = async (opts: {
  secretKey: CryptoKey;
  header: JWTHeaderParameters;
  payload: Record<string, unknown>;
}) =>
  new SignJWT(opts.payload)
    .setProtectedHeader(opts.header)
    .sign(opts.secretKey);

/**
 * base64url SHA-256 of a token — the `ath` claim of a DPoP proof. The claim is
 * defined in RFC 9449 §4.2, is REQUIRED for protected-resource access by
 * §7, and is validated (bound to the presented token) by §4.3 check 12.
 */
const athOf = (token: string) =>
  createHash('sha256').update(token).digest('base64url');

/**
 * Shared redis mock: each `beforeEach` gets a fresh in-memory replay store
 * (the default `set` emulates `SET key val NX EX` — first set wins) plus a
 * `vi.mocked(getSharedConnection)` stub pointing at it. Tests that need a
 * different store behavior (e.g. a connection outage) re-stub
 * `getSharedConnection` inside the test body.
 */
const mockRedis = () => {
  const seenJtiKeys = new Set<string>();
  const redis = {
    set: vi.fn(async (key: string) =>
      seenJtiKeys.has(key) ? null : (seenJtiKeys.add(key), 'OK'),
    ),
  };
  vi.mocked(getSharedConnection).mockResolvedValue(redis as never);
  return { redis, seenJtiKeys };
};

describe('atproto verifyDpop', () => {
  let secretKey: CryptoKey;
  let jwk: JWK;
  let redis: { set: ReturnType<typeof vi.fn> };

  beforeEach(async () => {
    const pair = await generateKeyPair('ES256');
    secretKey = pair.privateKey as CryptoKey;
    jwk = (await exportJWK(pair.publicKey)) as JWK;
    ({ redis } = mockRedis());
  });

  const validProof = async (jti = `jti-${Math.random()}`) =>
    makeProof({ secretKey, jwk, jti });

  it('accepts a well-formed proof and returns the jkt', async () => {
    const jkt = await verifyDpop(reqWith(await validProof()));
    expect(typeof jkt).toBe('string');
    expect(jkt?.length).toBeGreaterThan(10);
  });

  it('rejects a replayed proof (same jti twice)', async () => {
    const proof = await validProof('replay-jti');
    expect(await verifyDpop(reqWith(proof))).toBeTypeOf('string');
    expect(await verifyDpop(reqWith(proof))).toBeUndefined();
  });

  it('rejects a missing DPoP header', async () => {
    expect(await verifyDpop(reqWith(undefined))).toBeUndefined();
  });

  it('rejects a duplicated DPoP header (RFC 9449 §4.3 check 1: not more than one DPoP field)', async () => {
    // Multiple same-name `DPoP` fields arrive as a `string[]` header value,
    // not a single string. §4.3 check 1 requires at most one DPoP field, so
    // the array form must be rejected as an invalid proof — pinning the
    // `typeof proof !== 'string'` guard rather than leaving it implicit.
    const proof = await validProof('dup-dpop-jti');
    const req = reqWith(proof);
    (req as unknown as { headers: Record<string, unknown> }).headers.dpop = [
      proof,
      proof,
    ];
    expect(await verifyDpop(req)).toBeUndefined();
  });

  it('rejects a malformed proof', async () => {
    expect(await verifyDpop(reqWith('not-a-jwt'))).toBeUndefined();
    expect(await verifyDpop(reqWith('a.b.c.d'))).toBeUndefined();
  });

  it('rejects a JSON-scalar proof header (valid JSON, not an object) without throwing', async () => {
    // A *valid* JSON scalar header (`null` / a number / a string) parses
    // without throwing and previously flowed into `header.jwk` as a property
    // access on a scalar, throwing a `TypeError` out of the async guard and
    // surfacing as a 500 on attacker-controlled input. The guard must instead
    // reject it as an invalid proof (→ 401, not a crash).
    const scalarHeader = (raw: string) =>
      [
        Buffer.from(raw).toString('base64url'),
        Buffer.from('{}').toString('base64url'),
        Buffer.from('sig').toString('base64url'),
      ].join('.');
    for (const value of ['null', '123', '"POST"']) {
      await expect(verifyDpop(reqWith(scalarHeader(value)))).resolves.toBe(
        undefined,
      );
    }
  });

  it('rejects a proof whose header is a JSON array (not a plain object)', async () => {
    const arrayHeader = [
      Buffer.from('[]').toString('base64url'),
      Buffer.from('{}').toString('base64url'),
      Buffer.from('sig').toString('base64url'),
    ].join('.');
    await expect(verifyDpop(reqWith(arrayHeader))).resolves.toBe(undefined);
  });

  it('rejects a proof that carries htm/htu only in the JOSE header (not the payload)', async () => {
    // RFC 9449 §4.2 places htm/htu in the JWT payload. A legacy client that
    // still puts them in the protected header (with none in the payload) is
    // non-compliant and must be rejected — this is exactly the encoding the
    // pre-fix server wrongly expected, so it is pinned here to keep the
    // server from regressing to reading the header.
    const raw = await signRaw({
      header: {
        alg: 'ES256',
        typ: 'dpop+jwt',
        htm: 'GET',
        htu: `${BASE_URL}/xrpc/test`,
        jwk,
      } as unknown as JWTHeaderParameters,
      payload: { iat: nowSec(), jti: 'header-claims' },
      secretKey,
    });
    expect(await verifyDpop(reqWith(raw))).toBeUndefined();
  });

  it('accepts a payload-placed proof carrying a nonce claim (deliberate pin: the server issues no nonces)', async () => {
    // The server sends no `DPoP-Nonce` response header, so RFC 9449 §4.3
    // check 9 does not apply; a client-sent `nonce` claim is deliberately
    // ignored (accepted), mirroring the `ath`-absent tolerance pin.
    const raw = await signRaw({
      header: {
        alg: 'ES256',
        typ: 'dpop+jwt',
        jwk,
      },
      payload: {
        iat: nowSec(),
        jti: 'nonce-ignored',
        htm: 'GET',
        htu: `${BASE_URL}/xrpc/test`,
        nonce: 'client-sent-nonce',
      },
      secretKey,
    });
    expect(await verifyDpop(reqWith(raw))).toBeTypeOf('string');
  });

  it('rejects a proof declaring an algorithm other than ES256', async () => {
    // Declare EdDSA in the header; the alg pin rejects before signature check.
    const base = await validProof('ed-jti');
    const [h, p, sig] = base.split('.');
    const header = JSON.parse(Buffer.from(h, 'base64url').toString());
    header.alg = 'EdDSA';
    const forged = [
      Buffer.from(JSON.stringify(header)).toString('base64url'),
      p,
      sig,
    ].join('.');
    expect(await verifyDpop(reqWith(forged))).toBeUndefined();
  });

  it('rejects a stale proof (iat older than 60s)', async () => {
    const proof = await makeProof({
      secretKey,
      jwk,
      iat: nowSec() - 61,
      jti: 'stale-jti',
    });
    expect(await verifyDpop(reqWith(proof))).toBeUndefined();
  });

  it('rejects a proof issued too far in the future', async () => {
    const proof = await makeProof({
      secretKey,
      jwk,
      iat: nowSec() + 6,
      jti: 'future-jti',
    });
    expect(await verifyDpop(reqWith(proof))).toBeUndefined();
  });

  it('rejects a proof missing iat', async () => {
    const raw = await signRaw({
      header: {
        alg: 'ES256',
        typ: 'dpop+jwt',
        jwk,
      },
      payload: { jti: 'no-iat', htm: 'GET', htu: `${BASE_URL}/xrpc/test` },
      secretKey,
    });
    expect(await verifyDpop(reqWith(raw))).toBeUndefined();
  });

  it('rejects a proof missing jti', async () => {
    const raw = await signRaw({
      header: {
        alg: 'ES256',
        typ: 'dpop+jwt',
        jwk,
      },
      payload: { iat: nowSec(), htm: 'GET', htu: `${BASE_URL}/xrpc/test` },
      secretKey,
    });
    expect(await verifyDpop(reqWith(raw))).toBeUndefined();
  });

  it('rejects an htm that does not match the request method', async () => {
    const proof = await makeProof({ secretKey, jwk, jti: 'htm-jti' });
    expect(await verifyDpop(reqWith(proof, 'POST'))).toBeUndefined();
  });

  it('rejects an htu that does not match the request URL', async () => {
    const proof = await makeProof({ secretKey, jwk, jti: 'htu-jti' });
    expect(
      await verifyDpop(reqWith(proof, 'GET', '/xrpc/other')),
    ).toBeUndefined();
  });

  it('rejects a proof whose jkt does not match the expected key', async () => {
    const proof = await validProof('bound-jti');
    expect(await verifyDpop(reqWith(proof), 'not-the-thumbprint')).toBe(
      undefined,
    );
  });

  it('accepts a proof whose jkt matches the expected key', async () => {
    const { calculateJwkThumbprint } = await import('jose');
    const expected = await calculateJwkThumbprint(jwk);
    const proof = await validProof('bound-ok');
    expect(await verifyDpop(reqWith(proof), expected)).toBeTypeOf('string');
  });

  it('rejects a proof with a non dpop+jwt typ', async () => {
    const proof = await makeProof({
      secretKey,
      jwk,
      typ: 'jwt',
      jti: 'typ-jti',
    });
    expect(await verifyDpop(reqWith(proof))).toBeUndefined();
  });

  it('accepts a proof whose htu matches the request URI without a query string', async () => {
    // RFC 9449 §4.3: the proof htu is origin + path; the request may carry a
    // query string that is ignored for the comparison.
    const proof = await makeProof({
      secretKey,
      jwk,
      htu: `${BASE_URL}/xrpc/com.atproto.repo.describeRepo`,
      jti: 'htu-query',
    });
    expect(
      await verifyDpop(
        reqWith(proof, 'GET', '/xrpc/com.atproto.repo.describeRepo?foo=bar'),
      ),
    ).toBeTypeOf('string');
  });

  it('still rejects an htu that mismatches the path even when a query is present', async () => {
    const proof = await makeProof({
      secretKey,
      jwk,
      htu: `${BASE_URL}/xrpc/com.atproto.repo.describeRepo`,
      jti: 'htu-query-mismatch',
    });
    expect(
      await verifyDpop(
        reqWith(proof, 'GET', '/xrpc/com.atproto.repo.listRepos?foo=bar'),
      ),
    ).toBeUndefined();
  });

  it('accepts a proof carrying an ath that matches the presented access token', async () => {
    const token = 'at-access-token';
    const proof = await makeProof({
      secretKey,
      jwk,
      jti: 'ath-ok',
      ath: athOf(token),
    });
    expect(
      await verifyDpop(reqWith(proof, 'GET', '/xrpc/test', `DPoP ${token}`)),
    ).toBeTypeOf('string');
  });

  it('rejects a proof whose ath does not match the presented access token', async () => {
    const proof = await makeProof({
      secretKey,
      jwk,
      jti: 'ath-bad',
      ath: athOf('a-different-token'),
    });
    expect(
      await verifyDpop(reqWith(proof, 'GET', '/xrpc/test', 'DPoP some-token')),
    ).toBeUndefined();
  });

  it('rejects a proof carrying an ath but no Authorization header', async () => {
    const proof = await makeProof({
      secretKey,
      jwk,
      jti: 'ath-nobearer',
      ath: athOf('whatever'),
    });
    expect(await verifyDpop(reqWith(proof))).toBeUndefined();
  });

  it('rejects a proof whose ath binds a different access token than the one presented (two-token confusion)', async () => {
    // RFC 9449 §7 requires the `ath` on a protected-resource proof and §4.3
    // (check 12) binds it: a proof's `ath` must equal the hash of the access
    // token the SAME request presents — not merely "some" validly-hashed
    // token. The proof here is otherwise fully valid (fresh, unique jti,
    // matching htm/htu, signed by the expected key) and carries the `ath` of
    // token A, while the request presents token B. A verifyDpop that only
    // checked `ath` shape, or accepted any Authorization header, would let
    // this through; the digest must be computed from the presented token.
    const presented = 'presented-token-b';
    const proof = await makeProof({
      secretKey,
      jwk,
      jti: 'ath-two-token',
      ath: athOf('captured-token-a'),
    });
    expect(
      await verifyDpop(
        reqWith(proof, 'GET', '/xrpc/test', `DPoP ${presented}`),
      ),
    ).toBeUndefined();
    // Digest-shape pin: a proof whose `ath` is exactly the base64url SHA-256
    // of the PRESENTED token is accepted — computed fresh from the presented
    // token rather than a precomputed string.
    const matching = await makeProof({
      secretKey,
      jwk,
      jti: 'ath-two-token-ok',
      ath: athOf(presented),
    });
    expect(
      await verifyDpop(
        reqWith(matching, 'GET', '/xrpc/test', `DPoP ${presented}`),
      ),
    ).toBeTypeOf('string');
  });

  it('accepts an ath-less proof when a DPoP-bound access token is presented (deliberate pin)', async () => {
    // RFC 9449 §7 requires a protected-resource proof to carry `ath`; the
    // server-side check (auth.ts) binds `ath` only when the proof carries a
    // present, well-formed claim, so a proof with NO `ath` is accepted today
    // even when the request presents a bound access token. This is a
    // deliberate pin, not an accident: a captured `ath`-less proof stays replayable across an
    // access-token rotation within the 60s window, and enforcing §7
    // strictly (401 on an `ath`-less protected-resource proof) would break
    // clients that pre-date the binding. Load-bearing either way — if a
    // future change makes the server reject `ath`-less proofs, this test
    // must be updated to assert the rejection.
    const presented = 'bound-token-no-ath';
    const proofNoToken = await makeProof({ secretKey, jwk, jti: 'ath-absent' });
    expect(await verifyDpop(reqWith(proofNoToken))).toBeTypeOf('string');
    // A fresh proof (distinct `jti` — a replayed proof is rejected by the
    // replay guard, not the `ath` check) with the bound token presented.
    const proof = await makeProof({
      secretKey,
      jwk,
      jti: 'ath-absent-presented',
    });
    expect(
      await verifyDpop(
        reqWith(proof, 'GET', '/xrpc/test', `DPoP ${presented}`),
      ),
    ).toBeTypeOf('string');
  });

  it('fails closed when the Redis replay store is unavailable', async () => {
    // If the replay-store connection rejects (server down), the rejection
    // must propagate out of verifyDpop so no request can be authenticated
    // while the replay store is unavailable — never silently accepted.
    const outageError = new Error('redis down');
    vi.mocked(getSharedConnection).mockRejectedValue(outageError);
    const proof = await validProof('redis-outage-jti');
    await expect(verifyDpop(reqWith(proof))).rejects.toThrow(outageError);
  });

  it('stores each consumed jti with a bounded TTL (NX + EX)', async () => {
    // The jti keyset must stay bounded so a faulty client cannot grow it:
    // pin the exact options, a future refactor to `setEx` (or a dropped
    // `EX`) would go unnoticed without this.
    const proof = await validProof('ttl-jti');
    expect(await verifyDpop(reqWith(proof))).toBeTypeOf('string');
    expect(redis.set).toHaveBeenCalledWith(
      expect.stringContaining('atproto:dpop:jti:ttl-jti'),
      '1',
      expect.objectContaining({ NX: true, EX: 60 }),
    );
  });
});

describe('atproto bearerToken (direct)', () => {
  // Direct unit tests for the module's single RFC 6750 scheme-canonicalizing
  // Authorization parser. bearer/DPoP casing is normalized (RFC 6750 §2.1:
  // the scheme is case-insensitive); any other scheme or a malformed value
  // resolves to null, so the "presented token" used for the `ath` digest has
  // exactly one, well-defined notion across verifyDpop and requireAtprotoSession.
  const authReq = (value: string | undefined) =>
    ({
      headers: value === undefined ? {} : { authorization: value },
    }) as unknown as Request;

  it('returns null when the Authorization header is absent', () => {
    expect(bearerToken(authReq(undefined))).toBeNull();
  });

  it('returns null when the header has a scheme but no token', () => {
    expect(bearerToken(authReq('Bearer'))).toBeNull();
    expect(bearerToken(authReq('DPoP'))).toBeNull();
  });

  it('canonicalizes the bearer scheme case-insensitively', () => {
    expect(bearerToken(authReq('bearer abc'))).toEqual({
      scheme: 'Bearer',
      token: 'abc',
    });
    expect(bearerToken(authReq('BEARER abc'))).toEqual({
      scheme: 'Bearer',
      token: 'abc',
    });
    expect(bearerToken(authReq('Bearer abc'))).toEqual({
      scheme: 'Bearer',
      token: 'abc',
    });
  });

  it('canonicalizes the dpop scheme case-insensitively', () => {
    expect(bearerToken(authReq('dpop abc'))).toEqual({
      scheme: 'DPoP',
      token: 'abc',
    });
    expect(bearerToken(authReq('DPOP abc'))).toEqual({
      scheme: 'DPoP',
      token: 'abc',
    });
    expect(bearerToken(authReq('DPoP abc'))).toEqual({
      scheme: 'DPoP',
      token: 'abc',
    });
  });

  it('returns null for an unrecognized scheme (Basic / Token)', () => {
    expect(bearerToken(authReq('Basic abc'))).toBeNull();
    expect(bearerToken(authReq('Token abc'))).toBeNull();
  });

  it('returns null for malformed spacing (double space after the scheme)', () => {
    // "Bearer  token" (double space) splits to an empty leading token
    // segment; the parser must not treat it as a valid Bearer/DPoP token.
    expect(bearerToken(authReq('Bearer  token'))).toBeNull();
    expect(bearerToken(authReq('DPoP  token'))).toBeNull();
  });
});

describe('atproto validateAthBinding (direct)', () => {
  // Direct unit tests for the RFC 9449 §7 / §4.3 (check 12) `ath` binding,
  // isolated from the verifyDpop pipeline. `ath` is the base64url SHA-256 of
  // the presented access token; the binding rejects a mismatch so a captured
  // proof cannot survive an access-token rotation within the replay window.
  const noAuthReq = reqWith(undefined);
  const dpopAuthReq = (token: string) =>
    reqWith(undefined, 'GET', '/xrpc/test', `DPoP ${token}`);

  it('accepts an ath that matches the explicitly presented token', () => {
    const token = 'token-a';
    expect(validateAthBinding({ ath: athOf(token) }, noAuthReq, token)).toBe(
      true,
    );
  });

  it('rejects an ath that does not match the explicitly presented token', () => {
    expect(
      validateAthBinding({ ath: athOf('other') }, noAuthReq, 'token-b'),
    ).toBe(false);
  });

  it('falls back to the Authorization bearer token when no presented token is passed (match)', () => {
    const token = 'fallback-token';
    expect(validateAthBinding({ ath: athOf(token) }, dpopAuthReq(token))).toBe(
      true,
    );
  });

  it('falls back to the Authorization bearer token when no presented token is passed (mismatch)', () => {
    expect(
      validateAthBinding(
        { ath: athOf('some-other') },
        dpopAuthReq('presented'),
      ),
    ).toBe(false);
  });

  it('rejects an ath when no presented token and no Authorization bearer resolve a token', () => {
    // ath present, but there is no token to bind it to (no presented token,
    // no Authorization header) — fail closed rather than accept unbound.
    expect(validateAthBinding({ ath: athOf('anything') }, noAuthReq)).toBe(
      false,
    );
  });

  it('accepts an absent (missing) ath (deliberate §7 deviation pin)', () => {
    expect(validateAthBinding({}, noAuthReq)).toBe(true);
  });

  it('accepts an empty-string ath (treated as absent, deliberate pin)', () => {
    expect(validateAthBinding({ ath: '' }, noAuthReq)).toBe(true);
  });

  it('rejects a present but non-string ath (fail closed, not coerced to absent)', () => {
    // A present claim of the wrong type is malformed: it is rejected rather
    // than coerced into the tolerated "absent" case.
    expect(validateAthBinding({ ath: 123 }, noAuthReq)).toBe(false);
    expect(validateAthBinding({ ath: true }, noAuthReq)).toBe(false);
    expect(validateAthBinding({ ath: { x: 1 } }, noAuthReq)).toBe(false);
    expect(validateAthBinding({ ath: [1] }, noAuthReq)).toBe(false);
    expect(validateAthBinding({ ath: null }, noAuthReq)).toBe(false);
  });
});

describe('atproto validateJktBinding (direct)', () => {
  // Direct unit tests for the proof-key → cnf.jkt binding, isolated from the
  // verifyDpop pipeline. The mock dpopThumbprint resolves to the real RFC
  // 7638 thumbprint, so the comparison is exercised end to end.
  let jwk: JWK;
  let jkt: string;

  beforeEach(async () => {
    const pair = await generateKeyPair('ES256');
    jwk = (await exportJWK(pair.publicKey)) as JWK;
    const { calculateJwkThumbprint } = await import('jose');
    jkt = await calculateJwkThumbprint(jwk);
  });

  it('returns the key jkt when no expected jkt is bound (unbound flow)', async () => {
    await expect(validateJktBinding({ jwk })).resolves.toBe(jkt);
  });

  it('returns the key jkt when the expected jkt matches', async () => {
    await expect(validateJktBinding({ jwk }, jkt)).resolves.toBe(jkt);
  });

  it('returns undefined when the expected jkt does not match', async () => {
    await expect(
      validateJktBinding({ jwk }, 'not-the-thumbprint'),
    ).resolves.toBe(undefined);
  });
});

describe('atproto validateHtmHtu (direct)', () => {
  // RFC 9449 §4.3: htm must equal the request method, and htu must equal the
  // request origin + pathname (query/fragment ignored). Direct unit tests
  // pin the binding without the verifyDpop pipeline.
  const reqFor = (
    method: string,
    url: string,
    host: string | null = 'localhost',
  ) =>
    ({
      method,
      originalUrl: url,
      protocol: 'http',
      get: (name: string) => (name === 'host' ? host : null),
      headers: {},
    }) as unknown as Request;

  it('accepts a matching htm and htu (origin + pathname)', () => {
    expect(
      validateHtmHtu(
        { htm: 'GET', htu: 'http://localhost/xrpc/test' },
        reqFor('get', '/xrpc/test'),
      ),
    ).toBe(true);
  });

  it('ignores the query string when comparing htu', () => {
    expect(
      validateHtmHtu(
        { htm: 'GET', htu: 'http://localhost/xrpc/test' },
        reqFor('GET', '/xrpc/test?limit=5'),
      ),
    ).toBe(true);
  });

  it('rejects an htm that does not match the request method', () => {
    expect(
      validateHtmHtu(
        { htm: 'GET', htu: 'http://localhost/xrpc/test' },
        reqFor('POST', '/xrpc/test'),
      ),
    ).toBe(false);
  });

  it('rejects an htu that does not match the request URI', () => {
    expect(
      validateHtmHtu(
        { htm: 'GET', htu: 'http://localhost/xrpc/test' },
        reqFor('GET', '/xrpc/other'),
      ),
    ).toBe(false);
  });

  it('rejects when the request has no host header', () => {
    expect(
      validateHtmHtu(
        { htm: 'GET', htu: 'http://localhost/xrpc/test' },
        reqFor('GET', '/xrpc/test', null),
      ),
    ).toBe(false);
  });
});

describe('atproto requireAtprotoSession', () => {
  let secretKey: CryptoKey;
  let jwk: JWK;
  let jkt: string;
  let seenJtiKeys: Set<string>;

  const claims = (
    extra?: Partial<AtprotoSessionClaims>,
  ): AtprotoSessionClaims =>
    ({
      did: 'did:web:community.example:atproto:users:alice',
      profileId: 'p1',
      scope: 'com.atproto.access',
      ...extra,
    }) as AtprotoSessionClaims;

  const resWith = () => {
    const res = {
      status: vi.fn().mockReturnThis(),
      json: vi.fn().mockReturnThis(),
    } as unknown as Response & {
      status: ReturnType<typeof vi.fn>;
      json: ReturnType<typeof vi.fn>;
    };
    return res;
  };

  const bindJkt = async () => {
    const { calculateJwkThumbprint } = await import('jose');
    return calculateJwkThumbprint(jwk);
  };

  const proofFor = async (jti: string) => makeProof({ secretKey, jwk, jti });

  beforeEach(async () => {
    const pair = await generateKeyPair('ES256');
    secretKey = pair.privateKey as CryptoKey;
    jwk = (await exportJWK(pair.publicKey)) as JWK;
    jkt = await bindJkt();
    ({ seenJtiKeys } = mockRedis());
    vi.mocked(verifyAtprotoAccess).mockReset();
  });

  it('returns 400 when a DPoP-scheme bound token arrives without a DPoP header', async () => {
    vi.mocked(verifyAtprotoAccess).mockResolvedValue(claims({ jkt }));
    const res = resWith();
    const result = await requireAtprotoSession(
      reqWith(undefined, 'GET', '/xrpc/test', 'DPoP bound-token'),
      res,
    );
    expect(result).toBeUndefined();
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ error: 'InvalidRequest' }),
    );
  });

  it('returns 401 when a bound token arrives with the plain Bearer scheme', async () => {
    vi.mocked(verifyAtprotoAccess).mockResolvedValue(claims({ jkt }));
    const res = resWith();
    const result = await requireAtprotoSession(
      reqWith(undefined, 'GET', '/xrpc/test', 'Bearer bound-token'),
      res,
    );
    expect(result).toBeUndefined();
    expect(res.status).toHaveBeenCalledWith(401);
  });

  it('accepts a DPoP-scheme bound token with a valid matching proof', async () => {
    vi.mocked(verifyAtprotoAccess).mockResolvedValue(claims({ jkt }));
    const proof = await proofFor('session-ok');
    const res = resWith();
    const result = await requireAtprotoSession(
      reqWith(proof, 'GET', '/xrpc/test', 'DPoP bound-token'),
      res,
    );
    expect(result).toEqual(claims({ jkt }));
    expect(res.status).not.toHaveBeenCalled();
  });

  it('accepts an unbound token with the Bearer scheme (no proof needed)', async () => {
    vi.mocked(verifyAtprotoAccess).mockResolvedValue(claims());
    const res = resWith();
    const result = await requireAtprotoSession(
      reqWith(undefined, 'GET', '/xrpc/test', 'Bearer plain-token'),
      res,
    );
    expect(result).toEqual(claims());
  });

  it('accepts a lowercase `bearer` scheme for a bound token with a valid proof (case-insensitive scheme)', async () => {
    // RFC 6750 §2.1: the authentication scheme is case-insensitive; `bearer`
    // must be treated as `Bearer`, and a bound token presented with it (no
    // DPoP proof) must be rejected exactly as the canonical casing is.
    vi.mocked(verifyAtprotoAccess).mockResolvedValue(claims({ jkt }));
    const res = resWith();
    const result = await requireAtprotoSession(
      reqWith(undefined, 'GET', '/xrpc/test', 'bearer bound-token'),
      res,
    );
    expect(result).toBeUndefined();
    expect(res.status).toHaveBeenCalledWith(401);
    // And with a valid proof attached, `dpop` (lowercase) is treated as the
    // DPoP scheme and accepted.
    const proof = await proofFor('scheme-case-ok');
    const resOk = resWith();
    const resultOk = await requireAtprotoSession(
      reqWith(proof, 'GET', '/xrpc/test', 'dpop bound-token'),
      resOk,
    );
    expect(resultOk).toEqual(claims({ jkt }));
    expect(resOk.status).not.toHaveBeenCalled();
  });

  it('accepts an unbound token with the DPoP scheme and a valid proof (deliberate pin)', async () => {
    // The fourth scheme×binding combination: an UNBOUND token (no `cnf.jkt`)
    // presented with the `DPoP` scheme and a valid proof. The `claims.jkt`
    // guard in `requireAtprotoSession` skips proof verification entirely for
    // unbound tokens, so the attached proof is accepted but never even parsed.
    // The acceptance is deliberate, not an oversight: RFC 9449 §7 defines
    // the DPoP scheme for DPoP-BOUND tokens, and `bearerToken` accepts the
    // `DPoP` scheme unconditionally so clients that always set it are not
    // locked out when presenting an unbound token. Pinning this keeps a future
    // refactor that instead routed every `DPoP`-scheme request through
    // `verifyDpop` (which would 401 the no-proof variant) load-bearing: this
    // test would then fail, forcing the decision to be made on the record.
    vi.mocked(verifyAtprotoAccess).mockResolvedValue(claims());
    const proof = await proofFor('session-unbound-dpop');
    const res = resWith();
    const result = await requireAtprotoSession(
      reqWith(proof, 'GET', '/xrpc/test', 'DPoP unbound-token'),
      res,
    );
    expect(result).toEqual(claims());
    expect(res.status).not.toHaveBeenCalled();
    // The header is ignored for unbound tokens, not merely parsed-and-accepted:
    // a malformed DPoP value still succeeds because nothing reads it.
    const resMalformed = resWith();
    const resultMalformed = await requireAtprotoSession(
      reqWith('not.a.jwt', 'GET', '/xrpc/test', 'DPoP unbound-token'),
      resMalformed,
    );
    expect(resultMalformed).toEqual(claims());
    expect(resMalformed.status).not.toHaveBeenCalled();
    // And a well-formed proof signed with the WRONG key (signature does not
    // verify against its declared `jwk`) is equally ignored: it must not 401
    // the request nor touch the replay store. This pins that the unbound path
    // never calls `verifyDpop` at all — the proof is not just valid-tolerated,
    // it is never even validated.
    const wrongPair = await generateKeyPair('ES256');
    const wrongJwk = (await exportJWK(wrongPair.publicKey)) as JWK;
    const wrongKeyProof = await makeProof({
      secretKey,
      jwk: wrongJwk,
      jti: 'session-unbound-dpop-wrongkey',
    });
    const resWrong = resWith();
    const resultWrong = await requireAtprotoSession(
      reqWith(wrongKeyProof, 'GET', '/xrpc/test', 'DPoP unbound-token'),
      resWrong,
    );
    expect(resultWrong).toEqual(claims());
    expect(resWrong.status).not.toHaveBeenCalled();
    expect(seenJtiKeys).toEqual(new Set());
  });

  it('accepts an unbound token with a lowercase `dpop` scheme and a valid proof (case-insensitive scheme)', async () => {
    // RFC 6750 §2.1: the scheme is case-insensitive for every token kind, so
    // the unbound path — which skips proof verification entirely (no
    // `cnf.jkt`) — must accept `dpop` (lowercase) exactly as it accepts the
    // canonical `DPoP` casing the test above pins. Without this, the
    // round-7 scheme canonicalization could regress on the unbound path
    // (e.g. `bearerToken` canonicalizing bound tokens only) without tripping
    // the bound-token case test at the `bearer` line above.
    vi.mocked(verifyAtprotoAccess).mockResolvedValue(claims());
    const proof = await proofFor('session-unbound-dpop-lowercase');
    const res = resWith();
    const result = await requireAtprotoSession(
      reqWith(proof, 'GET', '/xrpc/test', 'dpop unbound-token'),
      res,
    );
    expect(result).toEqual(claims());
    expect(res.status).not.toHaveBeenCalled();
  });
});

describe('atproto DPoP over a real request', () => {
  let secretKey: CryptoKey;
  let jwk: JWK;

  beforeEach(async () => {
    const pair = await generateKeyPair('ES256');
    secretKey = pair.privateKey as CryptoKey;
    jwk = (await exportJWK(pair.publicKey)) as JWK;
    const { calculateJwkThumbprint } = await import('jose');
    const jkt = await calculateJwkThumbprint(jwk);
    mockRedis();
    vi.mocked(verifyAtprotoAccess).mockResolvedValue({
      did: 'did:web:community.example:atproto:users:alice',
      profileId: 'p1',
      scope: 'com.atproto.access',
      jkt,
    } as AtprotoSessionClaims);
  });

  it('verifies an RFC 9449 proof against a real request carrying a query string', async () => {
    // A live socket exercises req.protocol / req.get('host') / originalUrl
    // end to end: the client's htu omits the query string, the request
    // carries one, and RFC 9449 §4.3 compares both sides as origin + path.
    const app = express();
    app.get('/xrpc/com.atproto.repo.describeRepo', async (req, res) => {
      // Always end with a sent response (requireAtprotoSession already
      // responds on its auth-failure branches, so only send 200 when it
      // succeeded) — otherwise fetchOn's finally-drain would hang on an
      // unanswered request.
      try {
        const claims = await requireAtprotoSession(req, res);
        if (claims && !res.headersSent) res.status(200).json({ ok: true });
      } catch {
        if (!res.headersSent) res.status(500).json({ error: 'handler' });
      }
    });
    // The Host header carries the ephemeral port, so the proof htu must be
    // origin (with port) + path, per RFC 9449 §4.3; build it once fetchOn has
    // chosen the port.
    const response = await fetchOn(app, {
      path: '/xrpc/com.atproto.repo.describeRepo?limit=5',
      headers: async (port) => {
        const proof = await makeProof({
          secretKey,
          jwk,
          htu: `http://127.0.0.1:${port}/xrpc/com.atproto.repo.describeRepo`,
          jti: 'integration-jti',
        });
        return {
          authorization: 'DPoP bound-token',
          dpop: proof,
        };
      },
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
  });

  it('rejects a mismatched ath over the live socket (requireAtprotoSession wire path)', async () => {
    // Suggestion pin: a proof whose `ath` does not match the presented bound
    // token must be rejected at the wire level, not only by the direct
    // `validateAthBinding` unit suite. If a refactor dropped the `ath`-binding
    // call from `verifyDpop`, this socket-level test would fail even though
    // the isolated unit tests stayed green — closing the "mismatch path
    // re-opened at the wire" gap the unit suite cannot see.
    const app = express();
    app.get('/xrpc/com.atproto.repo.describeRepo', async (req, res) => {
      try {
        const claims = await requireAtprotoSession(req, res);
        if (claims && !res.headersSent) res.status(200).json({ ok: true });
      } catch {
        if (!res.headersSent) res.status(500).json({ error: 'handler' });
      }
    });
    const response = await fetchOn(app, {
      path: '/xrpc/com.atproto.repo.describeRepo',
      headers: async (port) => {
        const proof = await makeProof({
          secretKey,
          jwk,
          htu: `http://127.0.0.1:${port}/xrpc/com.atproto.repo.describeRepo`,
          jti: 'wire-ath-mismatch',
          // The bound token is `wire-bound-token`; a proof carrying the `ath`
          // of a DIFFERENT token is a mismatch the wire path must reject.
          ath: athOf('some-other-token'),
        });
        return {
          authorization: 'DPoP wire-bound-token',
          dpop: proof,
        };
      },
    });
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({
      error: 'AuthenticationRequired',
    });
  });

  it('accepts a matching ath under a lowercase `dpop` scheme over the live socket (digest over the presented token)', async () => {
    // Suggestion pin: the `ath` digest input is the token as presented (the
    // `Authorization` header's token field), not a re-canonicalized scheme.
    // Presenting the bound token with a lowercase `dpop` scheme and a matching
    // `ath` must succeed end to end. A refactor that re-derived the digest
    // from a re-canonicalized header, or from the raw header including the
    // scheme, would break the digest and this test would fail.
    const app = express();
    app.get('/xrpc/com.atproto.repo.describeRepo', async (req, res) => {
      try {
        const claims = await requireAtprotoSession(req, res);
        if (claims && !res.headersSent) res.status(200).json({ ok: true });
      } catch {
        if (!res.headersSent) res.status(500).json({ error: 'handler' });
      }
    });
    const response = await fetchOn(app, {
      path: '/xrpc/com.atproto.repo.describeRepo',
      headers: async (port) => {
        const proof = await makeProof({
          secretKey,
          jwk,
          htu: `http://127.0.0.1:${port}/xrpc/com.atproto.repo.describeRepo`,
          jti: 'wire-ath-lowercase',
          // Digest over the presented token exactly as the `Authorization`
          // header carries it (`bound-token-lower`); the lowercase `dpop`
          // scheme still resolves to DPoP, so the token field is identical.
          ath: athOf('bound-token-lower'),
        });
        return {
          authorization: 'dpop bound-token-lower',
          dpop: proof,
        };
      },
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
  });
});

describe('atproto OAuth auth-code grant', () => {
  it('binds the issued tokens to the presenting DPoP key (cnf.jkt, e2e)', async () => {
    // The full auth-code binding path (stored code → verifyChallenge →
    // createAtprotoTokens with the proof key's jkt) is exercised over a live
    // socket so the DPoP proof is validated exactly as in production. The
    // code is seeded directly through the oauth store (authorize is a
    // login-gated HTML form); the PKCE verifier matches the stored
    // challenge, and the DPoP header carries a proof from the key whose
    // jkt the issued access/refresh tokens must embed under `cnf`.
    const pair = await generateKeyPair('ES256');
    const secretKey = pair.privateKey as CryptoKey;
    const jwk = (await exportJWK(pair.publicKey)) as JWK;
    // Compute the expected thumbprint directly (not via the mocked helper),
    // so the assertion is independent of what verifyDpop computes.
    const { calculateJwkThumbprint } = await import('jose');
    const jkt = await calculateJwkThumbprint(jwk);
    // Map-backed redis so takeCode's GET sees exactly what the store wrote.
    const store = new Map<string, string>();
    const redis = {
      set: vi.fn(async (key: string, value: string) => {
        store.set(key, value);
        return 'OK';
      }),
      get: vi.fn(async (key: string) => store.get(key) ?? null),
      del: vi.fn(async (key: string) => {
        store.delete(key);
      }),
    };
    vi.mocked(getSharedConnection).mockResolvedValue(redis as never);
    vi.mocked(createAtprotoTokens).mockResolvedValue({
      accessJwt: 'access-jwt',
      refreshJwt: 'refresh-jwt',
    });

    const app = express();
    app.use(express.json());
    mountOauth(app);
    // Seed the code exactly as mountOauth's authorize handler stores it.
    await redis.set(
      'atproto:oauth:code:oauth-code-1',
      JSON.stringify({
        profileId: 'p1',
        did: 'did:web:community.example:atproto:users:alice',
        redirectUri: 'http://client.example/cb',
        codeChallenge: createHash('sha256')
          .update('verifier-1')
          .digest('base64url'),
      }),
    );

    const server = app.listen(0);
    const address = server.address();
    if (!address || typeof address === 'string') {
      server.close();
      throw new Error('no port');
    }
    const port = address.port;
    try {
      const proof = await makeProof({
        secretKey,
        jwk,
        htm: 'POST',
        htu: `http://127.0.0.1:${port}/oauth/token`,
        jti: 'oauth-code-jti',
      });
      const response = await fetch(`http://127.0.0.1:${port}/oauth/token`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          dpop: proof,
        },
        body: JSON.stringify({
          grant_type: 'authorization_code',
          code: 'oauth-code-1',
          redirect_uri: 'http://client.example/cb',
          code_verifier: 'verifier-1',
        }),
      });
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        access_token: 'access-jwt',
        refresh_token: 'refresh-jwt',
        token_type: 'DPoP',
      });
      // The jkt in the claims passed to createAtprotoTokens must be the
      // thumbprint of the PRESENTING proof key — the emitted tokens are the
      // ones bound to it.
      expect(createAtprotoTokens).toHaveBeenCalledWith(
        expect.objectContaining({
          did: 'did:web:community.example:atproto:users:alice',
          profileId: 'p1',
          jkt,
        }),
      );
    } finally {
      await closeServer(server);
    }
  });
});

describe('atproto requireDpopOnToken on /oauth/token', () => {
  // The guard actually mounted on POST /oauth/token — the entry point for
  // every AT client. These pin its wrapper contract (status, error shape,
  // "no valid proof → no tokens") over a live socket, mirroring the
  // requireAtprotoSession wrapper coverage: verifyDpop's own phases are
  // covered directly in the first suite; here only the mount does the work.
  let secretKey: CryptoKey;
  let jwk: JWK;

  beforeEach(async () => {
    const pair = await generateKeyPair('ES256');
    secretKey = pair.privateKey as CryptoKey;
    jwk = (await exportJWK(pair.publicKey)) as JWK;
    const { redis } = mockRedis();
    // No code is ever stored in this suite (it exercises the guard, not the
    // grant), so the code lookup resolves null for every request.
    vi.mocked(getSharedConnection).mockResolvedValue({
      ...redis,
      get: vi.fn(async () => null),
    } as never);
    vi.mocked(createAtprotoTokens).mockReset();
    vi.mocked(createAtprotoTokens).mockResolvedValue({
      accessJwt: 'access-jwt',
      refreshJwt: 'refresh-jwt',
    });
  });

  const tokenApp = () => {
    const app = express();
    app.use(express.json());
    mountOauth(app);
    return app;
  };

  const tokenRequest = (
    headers: (port: number) => Promise<Record<string, string>>,
  ) =>
    fetchOn(tokenApp(), {
      method: 'POST',
      path: '/oauth/token',
      body: JSON.stringify({
        grant_type: 'authorization_code',
        code: 'unused',
      }),
      headers,
    });

  const tokenProof = async (
    port: number,
    jti: string,
    extra?: { iat?: number; ath?: string },
  ) =>
    makeProof({
      secretKey,
      jwk,
      htm: 'POST',
      htu: `http://127.0.0.1:${port}/oauth/token`,
      jti,
      iat: extra?.iat,
      ath: extra?.ath,
    });

  it('rejects a request with no DPoP header (400 InvalidRequest, not token issuance)', async () => {
    const response = await tokenRequest(async () => ({
      'content-type': 'application/json',
    }));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: 'InvalidRequest',
      message: 'DPoP header required',
    });
    expect(createAtprotoTokens).not.toHaveBeenCalled();
  });

  it('rejects a DPoP header carrying a malformed proof (401 — a present proof that does not validate)', async () => {
    const response = await tokenRequest(async () => ({
      'content-type': 'application/json',
      dpop: 'not-a-jwt',
    }));
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({
      error: 'AuthenticationRequired',
      message: 'DPoP proof required',
    });
    expect(createAtprotoTokens).not.toHaveBeenCalled();
  });

  it('rejects a stale proof (iat older than 60s) on the token endpoint (401)', async () => {
    const response = await tokenRequest(async (port) => {
      const proof = await tokenProof(port, 'token-stale', {
        iat: nowSec() - 61,
      });
      return { 'content-type': 'application/json', dpop: proof };
    });
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({
      error: 'AuthenticationRequired',
    });
    expect(createAtprotoTokens).not.toHaveBeenCalled();
  });

  it('rejects a replayed proof (same jti twice) on the token endpoint', async () => {
    // Same jti presented on two requests: the first passes the guard and
    // fails downstream on the unknown code (400 'Invalid code'); the second
    // is rejected by the guard itself as a replay (401 'DPoP proof
    // required'). The two distinct statuses prove the replay guard, not the
    // grant, rejected the second request.
    const replay = async (port: number) => ({
      'content-type': 'application/json',
      dpop: await tokenProof(port, 'token-replay'),
    });
    const first = await tokenRequest(replay);
    expect(first.status).toBe(400);
    expect((await first.json()).message).toBe('Invalid code');
    const second = await tokenRequest(replay);
    expect(second.status).toBe(401);
    expect((await second.json()).message).toBe('DPoP proof required');
    expect(createAtprotoTokens).not.toHaveBeenCalled();
  });

  it('rejects an ath-carrying proof on the token endpoint (401 — no bearer is presented there)', async () => {
    const response = await tokenRequest(async (port) => {
      const proof = await tokenProof(port, 'token-ath', {
        ath: athOf('presented-token'),
      });
      return { 'content-type': 'application/json', dpop: proof };
    });
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({
      error: 'AuthenticationRequired',
    });
    expect(createAtprotoTokens).not.toHaveBeenCalled();
  });

  it('issues no tokens when the proof fails a later phase, and a valid proof passes the guard', async () => {
    // Each case is a request failing a different proof phase, so the
    // rejection lands inside the token handler (not earlier in the request
    // cycle) — the wrapper must answer 401, never a token response.
    const stale = await tokenRequest(async (port) => ({
      'content-type': 'application/json',
      dpop: await tokenProof(port, 'token-late-stale', {
        iat: nowSec() - 61,
      }),
    }));
    expect(stale.status).toBe(401);
    const malformed = await tokenRequest(async () => ({
      'content-type': 'application/json',
      dpop: 'h.p.s',
    }));
    expect(malformed.status).toBe(401);
    expect(createAtprotoTokens).not.toHaveBeenCalled();

    const ok = await tokenRequest(async (port) => ({
      'content-type': 'application/json',
      dpop: await tokenProof(port, 'token-ok'),
    }));
    // The grant still fails downstream (unknown code), but only AFTER the
    // proof was accepted — the token handler is reached past the guard.
    expect(ok.status).toBe(400);
    expect(await ok.json()).toMatchObject({
      error: 'InvalidRequest',
      message: 'Invalid code',
    });
  });
});
