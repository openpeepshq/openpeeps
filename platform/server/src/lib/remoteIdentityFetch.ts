import { Object as ApObject, type Actor } from '@fedify/fedify/vocab';
import { config } from '@openpeepshq/core/config';
import { hostnameOf, peerHostAllowed } from '@openpeepshq/core/federation';
import type {
  RemoteIdentity,
  RemoteIdentityFetcher,
} from '@openpeepshq/core/search';
import { asText, getActiveFederation } from '../federation/fedify';

/**
 * The fedify-backed `RemoteIdentityFetcher` used by the server search path.
 * Resolves a remote identity via WebFinger (`acct:handle@domain`) and loads
 * the actor document with the federation's document/context loaders, mapping
 * the result to the same `RemoteActorInput` shape the inbound Follow/Create
 * listeners use so `upsertRemoteActor` stores it identically.
 *
 * Mirrors the discovery pipeline's (`resolveRemoteAccount`) transport guards:
 * a configured request timeout on the WebFinger + actor fetch, and a
 * post-resolution `peerHostAllowed` check on the resolved actor URL so a
 * self-link that points off the allowlisted host is never ingested. The
 * resolver separately denies the queried domain, but that only covers the
 * WebFinger host, not where the actor document actually lives.
 *
 * Returns `undefined` (never throws) when federation is inactive, the actor
 * cannot be found, the fetch times out, the resolved actor's host is not on
 * the federation allowlist, or the document cannot be parsed.
 */
export const fedifyRemoteIdentityFetcher: RemoteIdentityFetcher = async (
  identity: RemoteIdentity,
) => {
  const active = getActiveFederation();
  if (!active) return undefined;
  const { federation, origin } = active;

  // A fresh context per fetch (no request-scoped cache) is intentional:
  // fedify contexts are cheap and stateless, so sharing one across calls
  // would only add mutable state.
  const ctx = federation.createContext(new URL(`${origin}/`), undefined);

  // A search query is synchronous and reachable by any local member, so the
  // two network round-trips below must not hang the response: bounded by the
  // same `requestTimeout` the outbound follow path uses.
  const timeoutMs = (await config()).activityPub.federation.requestTimeout;

  let descriptor;
  try {
    descriptor = await Promise.race([
      ctx.lookupWebFinger(`acct:${identity.handle}@${identity.domain}`),
      abortAfter(timeoutMs),
    ]);
  } catch {
    return undefined;
  }
  if (!descriptor) return undefined;

  // Prefer the ActivityPub self link; fall back to the webfinger subject.
  const selfHref =
    descriptor.links?.find(
      (link) =>
        link.rel === 'self' &&
        (link.type?.includes('activity') || link.type?.includes('ld+json')),
    )?.href ?? descriptor.subject;
  if (!selfHref) return undefined;

  let remoteDocument;
  try {
    remoteDocument = await Promise.race([
      ctx.documentLoader(selfHref),
      abortAfter(timeoutMs),
    ]);
  } catch {
    return undefined;
  }

  let actor: Actor;
  try {
    actor = (await ApObject.fromJsonLd(remoteDocument.document, {
      documentLoader: ctx.documentLoader,
      contextLoader: ctx.contextLoader,
      baseUrl: new URL(selfHref),
    })) as unknown as Actor;
  } catch {
    return undefined;
  }
  if (!actor.id) return undefined;

  // The self link can point to a different (non-allowlisted) host than the
  // one we WebFingered; re-check the resolved actor URL against the
  // federation allowlist before ingesting it (mirrors `resolveRemoteAccount`).
  const actorDomain = hostnameOf(actor.id) ?? identity.domain;
  if (!(await peerHostAllowed(actorDomain))) return undefined;

  return {
    uri: actor.id.href,
    handle: identity.handle,
    domain: actorDomain,
    inboxUrl: actor.inboxId?.href,
    sharedInboxUrl: actor.endpoints?.sharedInbox?.href ?? null,
    avatar: actor.imageId?.href ?? null,
    displayName: asText(actor.name),
    bio: asText(actor.summary),
    // publicKeyPem intentionally omitted: this is a search-time preview, and
    // the key arrives (and is ingested) with the first authenticated
    // interaction via the inbound Follow/Create listeners.
  };
};

/** Rejects after `ms` so `Promise.race` bounds a hanging network call. */
const abortAfter = (ms: number) =>
  new Promise<never>((_, reject) =>
    setTimeout(() => reject(new Error('timeout')), ms),
  );
