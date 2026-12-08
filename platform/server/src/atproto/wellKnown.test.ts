import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import { fetchOn } from '../lib/__tests__/httpTest';

const domain = 'community.example';

vi.mock('@openpeepshq/core/atproto', () => ({
  buildDidDocument: (input: {
    did: string;
    handle: string;
    domain: string;
    publicKeyDid: string;
  }) => ({
    '@context': [
      'https://www.w3.org/ns/did/v1',
      'https://w3id.org/security/multikey/v1',
    ],
    id: input.did,
    alsoKnownAs: [`at://${input.handle}.${input.domain}`],
    verificationMethod: [
      {
        id: `${input.did}#atproto`,
        type: 'Multikey',
        controller: input.did,
        publicKeyMultibase: input.publicKeyDid.replace(/^did:key:/, ''),
      },
    ],
    service: [
      {
        id: '#atproto_pds',
        type: 'AtprotoPersonalDataServer',
        serviceEndpoint: `https://${input.domain}`,
      },
    ],
  }),
  buildInstanceDidDocument: (handleDomain: string) => ({
    '@context': ['https://www.w3.org/ns/did/v1'],
    id: `did:web:${handleDomain}`,
    service: [
      {
        id: '#atproto_pds',
        type: 'AtprotoPersonalDataServer',
        serviceEndpoint: `https://${handleDomain}`,
      },
    ],
  }),
  // The route resolves the Host header through this helper. `fetch`/undici
  // rewrites the Host header to the connection target, so a test cannot set a
  // real `alice.community.example` Host — the helper is mocked per-test to
  // drive the Host->label resolution the route performs.
  handleFromAtHandle: vi.fn(() => null),
  loadLocalAtprotoIdentity: vi.fn(),
}));

vi.mock('@openpeepshq/core/config', () => ({
  config: vi.fn(async () => ({ atproto: { handleDomain: domain } })),
}));

const aliceIdentity = {
  id: 'p1',
  handle: 'alice',
  did: `did:web:${domain}:atproto:users:alice`,
  atHandle: `alice.${domain}`,
  publicKeyDid: 'did:key:zalice',
  privateKey: 'k',
};

describe('atproto well-known routes', () => {
  beforeEach(async () => {
    // `vi.resetModules()` does NOT re-run the `vi.mock` factory, so a prior
    // test's `mockResolvedValue`/`mockReturnValue` would leak and turn 404s
    // into 200s. Reset the atproto module's mock fns instead; each test
    // re-sets what it needs.
    const core = await import('@openpeepshq/core/atproto');
    for (const value of Object.values(core as Record<string, unknown>)) {
      if (typeof value === 'function' && (value as { mock?: unknown }).mock) {
        vi.mocked(value as unknown as () => unknown).mockReset();
      }
    }
  });

  const mount = async () => {
    const { mountWellKnown } = await import('./wellKnown');
    const app = express();
    mountWellKnown(app);
    return app;
  };

  it('serves the instance DID document as did+ld+json', async () => {
    const app = await mount();
    const res = await fetchOn(app, '/.well-known/did.json');
    expect(res.status).toBe(200);
    expect(res.contentType).toContain('application/did+ld+json');
    const body = res.json();
    expect(body.id).toBe(`did:web:${domain}`);
    const service = body.service as Array<Record<string, unknown>>;
    expect(service[0].id).toBe('#atproto_pds');
    expect('verificationMethod' in body).toBe(false);
  });

  it('serves a per-handle DID document', async () => {
    const { loadLocalAtprotoIdentity } = await import(
      '@openpeepshq/core/atproto'
    );
    vi.mocked(loadLocalAtprotoIdentity).mockResolvedValue(aliceIdentity);
    const app = await mount();
    const res = await fetchOn(app, '/atproto/users/alice/did.json');
    expect(res.status).toBe(200);
    expect(res.contentType).toContain('application/did+ld+json');
    const body = res.json();
    expect(body.id).toBe(`did:web:${domain}:atproto:users:alice`);
    expect(body.alsoKnownAs).toEqual([`at://alice.${domain}`]);
    const method = (
      body.verificationMethod as Array<Record<string, string>>
    )[0];
    expect(method.id).toBe(`did:web:${domain}:atproto:users:alice#atproto`);
    expect(method.publicKeyMultibase).toBe('zalice');
  });

  it('returns 404 for an unknown handle', async () => {
    const app = await mount();
    const res = await fetchOn(app, '/atproto/users/ghost/did.json');
    expect(res.status).toBe(404);
    expect(res.json().error).toBe('NotFound');
  });

  it('resolves atproto-did from the Host header', async () => {
    const { loadLocalAtprotoIdentity, handleFromAtHandle } = await import(
      '@openpeepshq/core/atproto'
    );
    // undici rewrites the Host header, so the Host->label step is driven via
    // the mocked helper; the route then loads the identity for that label.
    vi.mocked(handleFromAtHandle).mockReturnValue('alice');
    vi.mocked(loadLocalAtprotoIdentity).mockResolvedValue(aliceIdentity);
    const app = await mount();
    const res = await fetchOn(app, '/.well-known/atproto-did');
    expect(res.status).toBe(200);
    expect(res.contentType).toContain('text/plain');
    expect(res.text).toBe(`did:web:${domain}:atproto:users:alice`);
  });

  it('returns 404 for a foreign Host', async () => {
    const app = await mount();
    const res = await fetchOn(app, '/.well-known/atproto-did', {
      headers: { host: 'other.example' },
    });
    expect(res.status).toBe(404);
    expect(res.contentType).toContain('text/plain');
  });

  it('returns 404 on the bare handle domain', async () => {
    const app = await mount();
    const res = await fetchOn(app, '/.well-known/atproto-did', {
      headers: { host: domain },
    });
    expect(res.status).toBe(404);
  });
});
