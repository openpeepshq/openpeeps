import crypto from 'node:crypto';
import {
  SignJWT,
  jwtVerify,
  importJWK,
  type JWTPayload,
  type JWK,
  type KeyLike,
} from 'jose';
import nacl from 'tweetnacl';
import { uuidv7 } from 'uuidv7';
import { config } from '../config';
import { atprotoJwtSeed } from './identity';

export const ATPROTO_TOKEN_AUD = 'atproto';
export const ATPROTO_TOKEN_TYP = 'at+jwt';
export const ATPROTO_ACCESS_SCOPE = 'com.atproto.access';
export const ATPROTO_SESSION_EXP = '2h';
export const ATPROTO_REFRESH_EXP = '90d';

export type AtprotoJwtKey = {
  kid: string;
  /** Absent for previous (verify-only) keys. */
  privateKey?: KeyLike | Uint8Array;
  publicKey: KeyLike | Uint8Array;
  publicJwk: JWK;
};

type AtprotoKeySet = {
  active: AtprotoJwtKey;
  previous: AtprotoJwtKey[];
};

const toJwk = async (keyPair: nacl.SignKeyPair) => {
  const encode = (bytes: Uint8Array) =>
    Buffer.from(bytes).toString('base64url');
  return {
    publicKey: await importJWK({
      kty: 'OKP',
      crv: 'Ed25519',
      x: encode(keyPair.publicKey),
    }),
    privateKey: await importJWK({
      kty: 'OKP',
      crv: 'Ed25519',
      d: encode(keyPair.secretKey.subarray(0, 32)),
      x: encode(keyPair.publicKey),
    }),
  };
};

const keyFromSeed = async (kid: string, seed: Uint8Array) => {
  const keyPair = nacl.sign.keyPair.fromSeed(seed);
  const { publicKey, privateKey } = await toJwk(keyPair);
  return {
    kid,
    privateKey,
    publicKey,
    publicJwk: {
      kty: 'OKP',
      crv: 'Ed25519',
      x: Buffer.from(keyPair.publicKey).toString('base64url'),
      use: 'sig',
      alg: 'EdDSA',
    },
  } satisfies AtprotoJwtKey;
};

const keyFromPublicKey = async (kid: string, publicKey: string) => {
  const key = await importJWK({ kty: 'OKP', crv: 'Ed25519', x: publicKey });
  return {
    kid,
    publicKey: key,
    publicJwk: {
      kty: 'OKP',
      crv: 'Ed25519',
      x: publicKey,
      use: 'sig',
      alg: 'EdDSA',
    },
  } satisfies AtprotoJwtKey;
};

const initAtprotoKeys = async (): Promise<AtprotoKeySet> => {
  const { secrets, atproto } = await config();
  if (atproto.jwtKeys?.active?.privateKey) {
    const active = await keyFromSeed(
      atproto.jwtKeys.active.kid,
      new Uint8Array(
        Buffer.from(atproto.jwtKeys.active.privateKey, 'base64url'),
      ),
    );
    const previous = await Promise.all(
      (atproto.jwtKeys.previous ?? []).map((key) =>
        keyFromPublicKey(key.kid, key.publicKey),
      ),
    );
    return { active, previous };
  }
  // Legacy path: derive the key from the community JWT secret. Rotating
  // `secrets.jwt` rotates the AT trust root too — `atproto.jwtKeys` exists to
  // break that coupling.
  const active = await keyFromSeed(
    'atproto-legacy',
    atprotoJwtSeed(secrets.jwt),
  );
  return { active, previous: [] };
};

let keySetPromise: Promise<AtprotoKeySet> | undefined;

const atprotoJwtKeys = () => {
  if (!keySetPromise) keySetPromise = initAtprotoKeys();
  return keySetPromise;
};

/** Test seam: drop the cached key set so the next call re-reads config. */
export const resetAtprotoJwtForTests = () => {
  keySetPromise = undefined;
};

const atprotoIssuer = async () =>
  `https://${(await config()).atproto.handleDomain}`;

const signWithKey = async (
  key: AtprotoJwtKey,
  input: { payload: JWTPayload; expirationTime: string; typ?: string },
) => {
  const issuer = await atprotoIssuer();
  return new SignJWT(input.payload)
    .setProtectedHeader({
      alg: 'EdDSA',
      typ: input.typ ?? ATPROTO_TOKEN_TYP,
      kid: key.kid,
    })
    .setIssuedAt()
    .setIssuer(issuer)
    .setAudience(ATPROTO_TOKEN_AUD)
    .setExpirationTime(input.expirationTime)
    .setJti(uuidv7())
    .sign(key.privateKey as KeyLike);
};

const verifyWithKeys = async (token: string) => {
  const { active, previous } = await atprotoJwtKeys();
  const issuer = await atprotoIssuer();
  const parts = token.split('.');
  let kid: string | undefined;
  if (parts[0]) {
    try {
      const header = JSON.parse(
        Buffer.from(parts[0], 'base64url').toString(),
      ) as { kid?: unknown };
      if (typeof header.kid === 'string') kid = header.kid;
    } catch {
      // Malformed header: signature checks below reject the token.
    }
  }
  // The active key also verifies tokens with no `kid` (legacy tokens signed
  // before keys carried one).
  const candidates = [active, ...previous.filter((key) => key.kid === kid)];
  if (kid && !candidates.some((key) => key.kid === kid)) return undefined;
  for (const key of candidates) {
    const result = await jwtVerify(token, key.publicKey, {
      algorithms: ['EdDSA'],
      issuer,
      audience: ATPROTO_TOKEN_AUD,
    }).catch(() => undefined);
    if (result) return result.payload;
  }
  return undefined;
};

export type AtprotoSessionClaims = {
  did: string;
  profileId: string;
  scope: string;
  jkt?: string;
};

export const createAtprotoTokens = async (claims: AtprotoSessionClaims) => {
  const { active } = await atprotoJwtKeys();
  const payload: JWTPayload = {
    sub: claims.did,
    did: claims.did,
    profileId: claims.profileId,
    scope: claims.scope,
    ...(claims.jkt ? { cnf: { jkt: claims.jkt } } : {}),
  };
  const accessJwt = await signWithKey(active, {
    payload,
    expirationTime: ATPROTO_SESSION_EXP,
  });
  const refreshJwt = await signWithKey(active, {
    payload: { ...payload, tokenUse: 'refresh' },
    expirationTime: ATPROTO_REFRESH_EXP,
    typ: 'refresh+jwt',
  });
  return { accessJwt, refreshJwt };
};

export const verifyAtprotoAccess = async (
  token: string,
): Promise<AtprotoSessionClaims | undefined> => {
  const payload = await verifyWithKeys(token);
  if (!payload || payload.tokenUse === 'refresh') return undefined;
  if (typeof payload.did !== 'string') return undefined;
  if (typeof payload.profileId !== 'string') return undefined;
  if (payload.scope !== ATPROTO_ACCESS_SCOPE) return undefined;
  const jkt =
    payload.cnf && typeof payload.cnf === 'object'
      ? (payload.cnf as { jkt?: unknown }).jkt
      : undefined;
  return {
    did: payload.did,
    profileId: payload.profileId,
    scope: payload.scope,
    ...(typeof jkt === 'string' ? { jkt } : {}),
  };
};

export const verifyAtprotoRefresh = async (
  token: string,
): Promise<AtprotoSessionClaims | undefined> => {
  const payload = await verifyWithKeys(token);
  if (!payload || payload.tokenUse !== 'refresh') return undefined;
  if (typeof payload.did !== 'string') return undefined;
  if (typeof payload.profileId !== 'string') return undefined;
  // The scope is re-derived from the constant rather than trusted from the
  // payload, and `cnf.jkt` survives the refresh so the new access token stays
  // bound to the same DPoP key.
  const jkt =
    payload.cnf && typeof payload.cnf === 'object'
      ? (payload.cnf as { jkt?: unknown }).jkt
      : undefined;
  return {
    did: payload.did,
    profileId: payload.profileId,
    scope: ATPROTO_ACCESS_SCOPE,
    ...(typeof jkt === 'string' ? { jkt } : {}),
  };
};

/**
 * JWK thumbprint (RFC 7638, `jkt`) of a proof key. Shared single source of
 * truth for the thumbprint algorithm — the server's DPoP module uses this
 * rather than importing `jose`'s `calculateJwkThumbprint` directly, so the
 * binding math has exactly one implementation.
 */
export const dpopThumbprint = async (jwk: JWK) => {
  const { calculateJwkThumbprint } = await import('jose');
  return calculateJwkThumbprint(jwk);
};

export const randomOauthCode = () =>
  crypto.randomBytes(32).toString('base64url');

/** JWKS content: the active signing key plus the previous keys in their
 * rotation overlap, so tokens minted under a retired `kid` keep verifying
 * until their 90-day refresh lifetime ends. */
export const atprotoJwks = async () => {
  const { active, previous } = await atprotoJwtKeys();
  return [active.publicJwk, ...previous.map((key) => key.publicJwk)];
};

/** Active key's public JWK (kept for callers that only need the signing key). */
export const atprotoPublicJwk = async () =>
  (await atprotoJwtKeys()).active.publicJwk;
