import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { revokeSsoSessions } from '@openpeepshq/core/accessTokens';
import { apiEndpoint } from '../../../../../api/openpeeps/core/v1/sso/oidc/[id]/backchannel-logout/POST';

// Signatures are checked for real against keys served over HTTP; only the
// config and the token store are stubbed.
const idp = vi.hoisted(() => ({ jwksUri: '', keys: [] as object[], hits: 0 }));

vi.mock('@openpeepshq/core/config', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@openpeepshq/core/config')>();
  const provider = {
    id: 'kc',
    name: 'Keycloak',
    authorizationUrl: 'https://idp.example.com/auth',
    tokenUrl: 'https://idp.example.com/token',
    userinfoUrl: 'https://idp.example.com/userinfo',
    clientId: 'openpeeps',
  };
  return {
    ...actual,
    config: async () => ({
      ...actual.defaultConfig,
      sso: {
        ...actual.defaultConfig.sso,
        oidc: [
          { ...provider, jwksUri: idp.jwksUri },
          { ...provider, id: 'no-jwks' },
        ],
      },
    }),
  };
});
vi.mock('@openpeepshq/core/accessTokens', () => ({
  createSignedProfileAccessToken: vi.fn(),
  revokeAccessToken: vi.fn(),
  revokeSsoSessions: vi.fn(async () => 1),
}));

type Keys = Awaited<ReturnType<typeof generateKeyPair>>;
let providerKeys: Keys;
let otherKeys: Keys;
const jwksServer = createServer((_req, res) => {
  idp.hits += 1;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify({ keys: idp.keys }));
});

const now = () => Math.floor(Date.now() / 1000);
const validClaims = () => ({
  aud: 'openpeeps',
  iat: now(),
  sub: 'ada',
  sid: 's1',
  events: { 'http://schemas.openid.net/event/backchannel-logout': {} },
});

const sign = (claims: Record<string, unknown>, keys = providerKeys) =>
  new SignJWT(claims)
    .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
    .sign(keys.privateKey);

const send = (logoutToken: string, id = 'kc') =>
  apiEndpoint.handle({
    body: { logout_token: logoutToken },
    query: {},
    param: { id },
    event: {},
  });

describe('OIDC back-channel logout', () => {
  beforeAll(async () => {
    providerKeys = await generateKeyPair('RS256', { extractable: true });
    otherKeys = await generateKeyPair('RS256', { extractable: true });
    const jwk = await exportJWK(providerKeys.publicKey);
    idp.keys = [{ ...jwk, kid: 'k1', alg: 'RS256' }];
    await new Promise<void>((done) => jwksServer.listen(0, '127.0.0.1', done));
    const { port } = jwksServer.address() as AddressInfo;
    idp.jwksUri = `http://127.0.0.1:${port}/jwks`;
  });
  afterAll(() => {
    jwksServer.close();
  });
  beforeEach(() => vi.mocked(revokeSsoSessions).mockClear());

  it('ends the sessions the token names', async () => {
    await expect(send(await sign(validClaims()))).resolves.toEqual({});
    expect(revokeSsoSessions).toHaveBeenCalledWith('kc', {
      sub: 'ada',
      sid: 's1',
    });
  });

  it.each([
    ['another audience', { aud: 'another-client' }],
    ['no audience', { aud: undefined }],
    ['no logout event', { events: undefined }],
    ['a different event', { events: { 'http://example.com/other': {} } }],
    ['a nonce', { nonce: 'n' }],
    ['neither sub nor sid', { sub: undefined, sid: undefined }],
    ['no issue time', { iat: undefined }],
    ['an old issue time', { iat: now() - 3600 }],
    ['a past expiry', { exp: now() - 600 }],
  ])('rejects a token with %s', async (_name, change) => {
    const token = await sign({ ...validClaims(), ...change });
    await expect(send(token)).rejects.toMatchObject({ status: 400 });
    expect(revokeSsoSessions).not.toHaveBeenCalled();
  });

  it('rejects tokens the provider did not sign', async () => {
    const forged = await sign(validClaims(), otherKeys);
    for (const token of [forged, 'not-a-jwt']) {
      await expect(send(token)).rejects.toMatchObject({ status: 400 });
    }
    expect(revokeSsoSessions).not.toHaveBeenCalled();
  });

  it('rejects every token when the provider has no JWKS URL', async () => {
    const token = await sign(validClaims());
    await expect(send(token, 'no-jwks')).rejects.toMatchObject({ status: 400 });
    expect(revokeSsoSessions).not.toHaveBeenCalled();
  });

  it('404s for an unknown provider', async () => {
    const token = await sign(validClaims());
    await expect(send(token, 'nope')).rejects.toMatchObject({ status: 404 });
  });

  it('fetches the provider keys once', () => {
    expect(idp.hits).toBe(1);
  });
});
