import { describe, expect, it } from 'vitest';
import { SignJWT } from 'jose';
import {
  isAccountlessJwt,
  isServiceOnlyJwt,
  ssoProviderOfJwt,
} from '../tokenHelpers';

const unsignedJwt = async (identities: {
  profile?: string;
  account?: string;
  service?: string;
}) =>
  new SignJWT({ identities, scopes: [] })
    .setProtectedHeader({ alg: 'HS256' })
    .sign(new TextEncoder().encode('test'));

describe('isServiceOnlyJwt', () => {
  it('is true for service without profile', async () => {
    expect(isServiceOnlyJwt(await unsignedJwt({ service: 'observer' }))).toBe(
      true,
    );
  });

  it('is false for profile tokens', async () => {
    expect(
      isServiceOnlyJwt(await unsignedJwt({ profile: 'p1', account: 'a1' })),
    ).toBe(false);
  });
});

describe('authorizationSchema extra-claim tolerance (issue #2499)', () => {
  // Jam egress service tokens carry a `kind` claim selecting the identity
  // class; the Authorization schema must keep accepting payloads with it.
  it('still parses a service-only token that carries a kind claim', async () => {
    const jwt = await new SignJWT({
      identities: { service: 'observer' },
      scopes: [],
      kind: 'jam-egress',
    })
      .setProtectedHeader({ alg: 'HS256' })
      .sign(new TextEncoder().encode('test'));
    expect(isServiceOnlyJwt(jwt)).toBe(true);
    expect(isAccountlessJwt(jwt)).toBe(false);
  });
});

describe('isAccountlessJwt', () => {
  it('is true for guest profile without account', async () => {
    expect(isAccountlessJwt(await unsignedJwt({ profile: 'guest-1' }))).toBe(
      true,
    );
  });

  it('is false for login tokens with account', async () => {
    expect(
      isAccountlessJwt(await unsignedJwt({ profile: 'p1', account: 'a1' })),
    ).toBe(false);
  });

  it('is false for service-only tokens', async () => {
    expect(isAccountlessJwt(await unsignedJwt({ service: 'observer' }))).toBe(
      false,
    );
  });

  it('is false for empty/invalid tokens', () => {
    expect(isAccountlessJwt(undefined)).toBe(false);
    expect(isAccountlessJwt('')).toBe(false);
    expect(isAccountlessJwt('not-a-jwt')).toBe(false);
  });
});

describe('ssoProviderOfJwt', () => {
  it('reads the provider an SSO session was issued for', async () => {
    const jwt = await new SignJWT({
      identities: { profile: 'p1', account: 'a1' },
      scopes: [],
      ssoProvider: 'keycloak',
    })
      .setProtectedHeader({ alg: 'HS256' })
      .sign(new TextEncoder().encode('test'));
    expect(ssoProviderOfJwt(jwt)).toBe('keycloak');
  });

  it('is undefined for other sessions and unreadable tokens', async () => {
    expect(
      ssoProviderOfJwt(await unsignedJwt({ profile: 'p1', account: 'a1' })),
    ).toBeUndefined();
    expect(ssoProviderOfJwt('not-a-jwt')).toBeUndefined();
    expect(ssoProviderOfJwt(undefined)).toBeUndefined();
  });
});
