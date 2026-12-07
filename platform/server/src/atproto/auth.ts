import { createHash } from 'node:crypto';
import type { Request, Response } from 'express';
import { errors, importJWK, jwtVerify, type JWK, type JWTPayload } from 'jose';
import {
  ATPROTO_ACCESS_SCOPE,
  dpopThumbprint,
  type AtprotoSessionClaims,
  verifyAtprotoAccess,
} from '@openpeepshq/core/atproto';
import { getSharedConnection } from '@openpeepshq/core/redis';
import { logger } from '@openpeepshq/core/log';
import { authRequired, invalidRequest } from './errors';

const log = logger('server:atproto:auth');

/** RFC 9449 proof freshness window: past/future skew both bounded. */
const ATPROTO_DPOP_MAX_AGE_SEC = 60;
const ATPROTO_DPOP_MAX_FUTURE_SEC = 5;
const ATPROTO_DPOP_JTI_TTL_SEC = 60;

/**
 * The DPoP proof algorithms this server accepts. Single source of truth for
 * both the enforcement below (header check + pinned `jwtVerify` algorithms)
 * and the `dpop_signing_alg_values_supported` metadata in `wellKnown.ts` —
 * keep the advertised set and the enforced set from drifting apart.
 */
export const DPOP_SIGNING_ALGS = ['ES256'] as const;

const dpopJtiKey = (jti: string) => `atproto:dpop:jti:${jti}`;

/**
 * Static (non-payload) fields of a DPoP proof's protected header. Per
 * RFC 9449 §4.2 only `typ` / `alg` / `jwk` belong in the JOSE header; the
 * `htm` / `htu` / `iat` / `jti` claims live in the JWT payload (see
 * `validateHtmHtu` / `validateProofTiming`, which read them from the
 * signature-verified payload).
 */
type DpopProofHeader = {
  jwk?: JWK;
  alg?: string;
  typ?: string;
};

/**
 * The expected failures of `importJWK` / `jwtVerify` are jose's `JOSEError`
 * subclasses (malformed JWK, bad signature, invalid JWT) — those stay silent
 * validation rejections. Anything else (a crypto backend failure, an
 * unexpected throw from inside jose) is a system error, not a bad proof: log
 * it so it cannot be swallowed silently, and still reject.
 */
const joseErrorOrLog = (phase: string, error: unknown): undefined => {
  if (!(error instanceof errors.JOSEError)) {
    log.error(`DPoP validation (${phase}) raised an unexpected error`, error);
  }
  return undefined;
};

/**
 * Consumes the replay marker for a proof `jti`. Returns true the first time a
 * `jti` is seen and false on any later attempt, so a replayed (or in-flight
 * duplicate) proof is rejected while the 60s TTL bounds the keyset.
 *
 * The `jti` alone identifies the key, but a replay attempt is never keyed on
 * `jti` alone: `verifyDpop` first binds the proof's `htm` to the request
 * method and `htu` to its origin+pathname (RFC 9449 §4.3) and verifies the
 * proof signature with the `jwk` embedded in its header, all before this
 * lookup. A captured proof replayed against a different method or path
 * therefore fails those guards, and a re-issued proof is rejected by the
 * signature check — the `jti` marker is the final backstop for an exact
 * replay of an otherwise-valid proof.
 */
const consumeDpopJti = async (jti: string): Promise<boolean> => {
  const redis = await getSharedConnection();
  const result = await redis.set(dpopJtiKey(jti), '1', {
    NX: true,
    EX: ATPROTO_DPOP_JTI_TTL_SEC,
  });
  return result !== null;
};

/**
 * Parse the proof's protected header and check its static fields (alg, typ,
 * jwk). Returns `undefined` for anything that is not a well-formed
 * `dpop+jwt` header carrying an `ES256` `jwk`.
 *
 * The header segment is decoded with `JSON.parse`, whose result is not
 * trusted: a *valid* JSON scalar (`null`, a number, a string — e.g. a proof
 * whose header segment is `base64url("null")`) parses without throwing and
 * would otherwise flow into `header.jwk` as a property access on a scalar.
 * `importJWK`/`jwtVerify` reject malformed keys (caught by `joseErrorOrLog`),
 * so the failure mode is fail-closed, but a scalar header would throw a
 * `TypeError` out of the async `requireAtprotoSession` handler and become a
 * 500 on attacker-controlled input. Reject the parsed header unless it is a
 * plain object so the helper is total over any attacker-controlled `DPoP`
 * value.
 */
const parseProofHeader = (proof: string): DpopProofHeader | undefined => {
  const parts = proof.split('.');
  if (parts.length !== 3) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(parts[0], 'base64url').toString());
  } catch {
    return undefined;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
    return undefined;
  const header = parsed as DpopProofHeader;
  // `jwk` flows into `importJWK` unvalidated by jose's own checks; require a
  // string `kty` up front so a malformed key fails closed at the shape check
  // rather than deep inside `importJWK` (behavior-preserving hardening).
  if (
    !header.jwk ||
    typeof header.jwk !== 'object' ||
    Array.isArray(header.jwk) ||
    typeof (header.jwk as JWK).kty !== 'string'
  ) {
    return undefined;
  }
  if (
    typeof header.alg !== 'string' ||
    !(DPOP_SIGNING_ALGS as readonly string[]).includes(header.alg)
  )
    return undefined;
  if (header.typ !== 'dpop+jwt') return undefined;
  return header;
};

/**
 * Bind `htm` to the request method and `htu` to its URI (RFC 9449 §4.3).
 *
 * RFC 9449 §4.2 places `htm`/`htu` in the JWT **payload** (alongside `jti` /
 * `iat`), not in the JOSE header — so this reads them from the
 * signature-verified payload, never from the unauthenticated header segment.
 *
 * @internal phase helper of {@link verifyDpop}; pure, side-effect-free, and
 * exported so the binding contract can be unit-tested in isolation.
 */
export const validateHtmHtu = (payload: JWTPayload, req: Request): boolean => {
  const method = req.method.toUpperCase();
  if (payload.htm !== method) return false;
  const host = req.get('host');
  if (!host) return false;
  // RFC 9449 §4.3: compare htu against the request URI ignoring query and
  // fragment. Upstream normalizes both sides to origin + pathname.
  const u = new URL(req.originalUrl, `${req.protocol}://${host}`);
  return payload.htu === `${u.origin}${u.pathname}`;
};

/** Check `iat` freshness; returns the proof `jti` when both it and `jti` hold. */
const validateProofTiming = (
  payload: JWTPayload,
  now: number,
): string | undefined => {
  // The server issues no DPoP nonces (no `DPoP-Nonce` response header
  // anywhere), so RFC 9449 §4.3 check 9 does not apply today; a client-sent
  // `nonce` claim is deliberately ignored (accepted) — mirroring the
  // `ath`-absent tolerance pinned in auth.test.ts.
  const iat = payload.iat;
  if (
    typeof iat !== 'number' ||
    iat < now - ATPROTO_DPOP_MAX_AGE_SEC ||
    iat > now + ATPROTO_DPOP_MAX_FUTURE_SEC
  ) {
    return undefined;
  }
  const jti = payload.jti;
  if (typeof jti !== 'string' || jti.length === 0) return undefined;
  return jti;
};

/**
 * Bind a present `ath` to the presented access token.
 *
 * RFC 9449 §7: a proof presented with a DPoP-bound access token MUST carry
 * `ath` — the base64url SHA-256 of that token (defined at §4.2). When a proof
 * carries an `ath`, §4.3 (check 12) binds it: a mismatching `ath` is rejected
 * so a captured proof cannot survive an access-token rotation within the
 * replay window. A proof that carries no `ath` is a client-side violation of
 * the §7 MUST; the server accepts it here as a deliberate compatibility
 * deviation from the RFC — rather than 401-ing clients that pre-date the
 * binding — and the `ath-absent` test in auth.test.ts pins this behavior.
 *
 * `presentedToken` is the token the `ath` claim binds to: the exact token the
 * `cnf.jkt` claims were verified against, so the digest is computed over it
 * rather than over a re-split of the `Authorization` header. When it is
 * undefined the check falls back to `bearerToken(req)?.token` — the
 * module's single RFC 6750 scheme-canonicalizing `Authorization` parser — so
 * the `ath` digest has exactly one notion of "the presented token",
 * alongside the one-implementation thumbprint invariant. Note the fallback
 * does NOT actually find a token on the one caller that uses it:
 * `requireDpopOnToken` (the `POST /oauth/token` guard) receives no
 * `Authorization` header — the token endpoint presents a bare DPoP proof — so
 * there the fallback resolves `undefined` and any proof carrying an `ath` is
 * rejected (`if (!token) return false`). The `ath-absent` / `ath-carrying`
 * token-endpoint tests in auth.test.ts pin exactly that no-token outcome.
 *
 * @internal phase helper of {@link verifyDpop}; pure, side-effect-free, and
 * exported so the binding contract can be unit-tested in isolation.
 *
 * @see the `ath-absent` test in auth.test.ts — the deliberate deviation from
 * RFC 9449 §7 (accepting `ath`-less proofs) is load-bearing and pinned there.
 */
export const validateAthBinding = (
  payload: JWTPayload,
  req: Request,
  presentedToken?: string,
): boolean => {
  const ath = payload.ath;
  // Absent (undefined) or empty-string `ath` is a §7 violation the server
  // deliberately tolerates (see docstring). A PRESENT `ath` of any other type
  // is malformed and is rejected (fail closed) rather than coerced to the
  // absent case, so a mistyped/malicious claim cannot slip past the binding.
  if (ath === undefined || ath === '') return true;
  if (typeof ath !== 'string') return false;
  const token = presentedToken ?? bearerToken(req)?.token;
  if (!token) return false;
  const expectedAth = createHash('sha256').update(token).digest('base64url');
  return ath === expectedAth;
};

/**
 * Bind the proof key to the token's `cnf.jkt`; returns the key's `jkt`.
 *
 * @internal phase helper of {@link verifyDpop}; pure, side-effect-free, and
 * exported so the binding contract can be unit-tested in isolation.
 */
export const validateJktBinding = async (
  header: DpopProofHeader,
  expectedJkt?: string,
): Promise<string | undefined> => {
  const jkt = await dpopThumbprint(header.jwk!);
  if (expectedJkt && jkt !== expectedJkt) return undefined;
  return jkt;
};

/**
 * Verifies the DPoP proof carried by `req` against RFC 9449 §4.3. Returns the
 * proof key's `jkt` (RFC 7638 thumbprint) when the proof is valid, otherwise
 * `undefined`.
 *
 * `presentedToken`, when the caller has already parsed the `Authorization`
 * header with `bearerToken`, is the token the `ath` claim is bound to;
 * callers without it (`requireDpopOnToken`) leave it undefined, in which
 * case the `ath` check falls back to the module's RFC 6750
 * scheme-canonicalizing `bearerToken` parser.
 *
 * A failure to reach the replay store (Redis outage) propagates as a thrown
 * error rather than rejecting the proof: the replay backstop must never fail
 * open.
 *
 * @see the `ath-absent` test in auth.test.ts — the deliberate deviation from
 * RFC 9449 §7 (accepting `ath`-less proofs) is load-bearing and pinned there.
 */
export const verifyDpop = async (
  req: Request,
  expectedJkt?: string,
  presentedToken?: string,
): Promise<string | undefined> => {
  const proof = req.headers.dpop;
  if (typeof proof !== 'string') return undefined;
  const header = parseProofHeader(proof);
  if (!header) return undefined;
  const key = await importJWK(header.jwk!, header.alg).catch((error: unknown) =>
    joseErrorOrLog('importJWK', error),
  );
  if (!key) return undefined;
  const verified = await jwtVerify(proof, key, {
    algorithms: [...DPOP_SIGNING_ALGS],
  }).catch((error: unknown) => joseErrorOrLog('jwtVerify', error));
  if (!verified) return undefined;
  // `htm`/`htu` live in the RFC 9449 payload, so the binding is checked
  // against the signature-verified payload (not the unauthenticated header)
  // and only after `jwtVerify`.
  if (!validateHtmHtu(verified.payload, req)) return undefined;
  const jti = validateProofTiming(
    verified.payload,
    Math.floor(Date.now() / 1000),
  );
  if (!jti) return undefined;
  if (!validateAthBinding(verified.payload, req, presentedToken))
    return undefined;
  // Bind the proof key to the token's `cnf.jkt` before consuming the `jti`,
  // so only a fully-valid proof spends a `jti` slot. A mismatched `jkt` would
  // otherwise consume the slot and cause the next legitimate proof with the
  // same `jti` to be rejected as a replay.
  const jkt = await validateJktBinding(header, expectedJkt);
  if (!jkt) return undefined;
  const fresh = await consumeDpopJti(jti);
  if (!fresh) {
    log.info(`Rejected replayed DPoP proof (jti=${jti.slice(0, 8)}…)`);
    return undefined;
  }
  return jkt;
};

export const bearerToken = (req: Request) => {
  const header = req.headers.authorization;
  if (!header) return null;
  const [rawScheme, token] = header.split(' ');
  if (!token) return null;
  // RFC 6750 §2.1: the authentication scheme is case-insensitive, so
  // canonicalize the case here instead of comparing raw client casing.
  const lower = rawScheme.toLowerCase();
  if (lower !== 'bearer' && lower !== 'dpop') return null;
  const scheme = lower === 'bearer' ? 'Bearer' : 'DPoP';
  return { scheme, token };
};

export const requireAtprotoSession = async (
  req: Request,
  res: Response,
): Promise<AtprotoSessionClaims | undefined> => {
  const parsed = bearerToken(req);
  if (!parsed) {
    authRequired(res);
    return undefined;
  }
  const claims = await verifyAtprotoAccess(parsed.token);
  if (!claims || claims.scope !== ATPROTO_ACCESS_SCOPE) {
    authRequired(res, 'Invalid AT Protocol session');
    return undefined;
  }
  if (claims.jkt) {
    if (parsed.scheme === 'DPoP' && typeof req.headers.dpop !== 'string') {
      invalidRequest(res, 'DPoP header required');
      return undefined;
    }
    if (parsed.scheme !== 'DPoP') {
      // The access token is bound to a DPoP key (cnf.jkt): it may only be
      // presented with a DPoP proof, so a plain Bearer request is rejected.
      authRequired(res, 'DPoP proof required');
      return undefined;
    }
    const jkt = await verifyDpop(req, claims.jkt, parsed.token);
    if (!jkt) {
      authRequired(res, 'DPoP proof required');
      return undefined;
    }
  }
  return claims;
};

/**
 * DPoP guard for `POST /oauth/token`. A missing `DPoP` header is a 400
 * (`InvalidRequest`) — the client used the endpoint at all, so the request
 * itself is invalid; a PRESENT proof that fails validation is a 401
 * (`AuthenticationRequired`) — the authentication material is unusable.
 */
export const requireDpopOnToken = async (req: Request, res: Response) => {
  if (typeof req.headers.dpop !== 'string') {
    invalidRequest(res, 'DPoP header required');
    return undefined;
  }
  const jkt = await verifyDpop(req);
  if (!jkt) {
    authRequired(res, 'DPoP proof required');
    return undefined;
  }
  return jkt;
};
