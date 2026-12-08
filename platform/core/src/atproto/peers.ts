import { hostIsAllowed } from '@openpeepshq/common/lib';
import type { RedisClientType } from 'redis';
import { config } from '../config';
import { getSharedConnection } from '../redis/connection';
import { logger } from '../log';

const log = logger('app:atproto:peers');

export const hostnameOf = (value: string | string[] | URL): string | null => {
  const raw = Array.isArray(value) ? value[0] : value;
  if (raw == null) return null;
  try {
    const host = new URL(raw).hostname.trim().toLowerCase().replace(/\.$/, '');
    return host || null;
  } catch {
    return null;
  }
};

export const pdsHostAllowed = async (
  value: string | URL | null | undefined,
): Promise<boolean> => {
  if (value == null) return false;
  const host = hostnameOf(
    typeof value === 'string' && !value.includes('://')
      ? `https://${value}`
      : value,
  );
  if (!host) return false;
  const cfg = await config();
  return hostIsAllowed(host, cfg.atproto.allowedPdsHosts);
};

export const atprotoIsActive = async (): Promise<boolean> =>
  (await config()).atproto.active;

export const atprotoIngestEnabled = async (): Promise<boolean> => {
  const cfg = await config();
  return cfg.atproto.active && cfg.atproto.ingestEnabled;
};

interface DidDocument {
  id: string;
  service?: Array<{ id: string; serviceEndpoint: string | string[] }>;
}

const DID_DOC_TTL = 3600; // 1 hour cache

// Redis is a best-effort cache here: if it is unavailable the DID document is
// simply resolved (or not) without a cache, so a failure never blocks the
// ingest path. The helper centralizes that "unavailable → return null"
// behavior for both the read and the write.
const withRedis = async <T>(
  op: (redis: RedisClientType) => Promise<T>,
): Promise<T | null> => {
  try {
    return await op(await getSharedConnection());
  } catch {
    return null;
  }
};

// Shared fetch-and-parse for DID document lookups: a non-OK response returns
// `null` silently (a 404 is an ordinary "DID not found", not an error), while
// a network/parse fault is logged here and also degrades to `null`, so the
// same helper serves both the PLC and web resolvers.
const fetchJson = async (url: string): Promise<DidDocument | null> => {
  let resp: Response;
  try {
    resp = await fetch(url);
  } catch (err) {
    log.warn({ url, err }, 'DID document fetch failed');
    return null;
  }
  if (!resp.ok) return null;
  try {
    return (await resp.json()) as DidDocument;
  } catch (err) {
    log.warn({ url, err }, 'DID document fetch failed');
    return null;
  }
};

export const resolveDidDocument = async (
  did: string,
): Promise<DidDocument | null> => {
  if (!did.startsWith('did:plc:') && !did.startsWith('did:web:')) {
    return null;
  }

  const cacheKey = `atproto:did:${did}`;
  const cached = await withRedis((redis) => redis.get(cacheKey));
  if (cached) {
    return JSON.parse(cached) as DidDocument;
  }

  let doc: DidDocument | null = null;

  if (did.startsWith('did:plc:')) {
    const cfg = await config();
    const plcUrl = cfg.atproto.plcDirectory || 'https://plc.directory';
    doc = await fetchJson(`${plcUrl}/${did}`);
  } else if (did.startsWith('did:web:')) {
    const webPart = did.replace('did:web:', '');
    doc = await fetchJson(`https://${webPart}/.well-known/did.json`);
  }

  if (doc) {
    await withRedis((redis) =>
      redis.set(cacheKey, JSON.stringify(doc), { EX: DID_DOC_TTL }),
    );
  }

  return doc;
};

export interface IngestGuardResult {
  allowed: boolean;
  reason?: string;
}

export const canIngestFrom = async (
  did: string,
  pdsEndpoint: string,
  sourceHost: string,
  handleDomain: string,
): Promise<IngestGuardResult> => {
  // 1. Source host must be allowlisted
  if (!(await pdsHostAllowed(sourceHost))) {
    return { allowed: false, reason: 'source host not allowlisted' };
  }

  // 2. Resolve DID document and verify PDS endpoint matches source
  const doc = await resolveDidDocument(did);
  if (!doc) {
    return { allowed: false, reason: 'could not resolve DID document' };
  }

  // 2a. did:web: the DID's own web host is its method authority. The
  // #atproto_pds endpoint below is data that host serves, so it cannot be
  // trusted to bind the DID to the committing PDS (an attacker-controlled
  // did:web host could name an allowlisted PDS and be ingested under it).
  // For did:plc the directory is a trusted third party, so only its
  // #atproto_pds endpoint binds the PDS.
  if (did.startsWith('did:web:')) {
    const webHost = hostnameOf(`https://${did.replace('did:web:', '')}`);
    if (!webHost || !sourceHost.includes(webHost)) {
      return {
        allowed: false,
        reason: `did:web authority (${webHost}) does not match source host (${sourceHost})`,
      };
    }
  }

  const didPdsHost = doc.service?.find(
    (s) => s.id === '#atproto_pds',
  )?.serviceEndpoint;
  if (!didPdsHost) {
    return {
      allowed: false,
      reason: 'DID document missing atproto_pds service',
    };
  }

  const resolvedHost = hostnameOf(didPdsHost);
  if (!resolvedHost || resolvedHost !== sourceHost) {
    return {
      allowed: false,
      reason: `DID PDS endpoint (${resolvedHost}) does not match source host (${sourceHost})`,
    };
  }

  // 3. Reject DIDs belonging to our own handleDomain
  if (resolvedHost.includes(handleDomain)) {
    return { allowed: false, reason: 'DID belongs to our own domain' };
  }

  return { allowed: true };
};
