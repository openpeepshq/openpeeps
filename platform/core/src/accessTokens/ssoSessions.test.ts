import { beforeEach, describe, expect, it, vi } from 'vitest';
import { accessTokensMapping } from './mapping';
import { revokeAccessToken } from './mutations';
import { revokeSsoSessions } from './ssoSessions';

vi.mock('../db', () => ({ allpeepDb: async () => ({ db: {} }) }));
vi.mock('./mapping', () => ({ accessTokensMapping: { all: vi.fn() } }));
vi.mock('./mutations', () => ({ revokeAccessToken: vi.fn() }));

const token = (id: string, claims: object, extra: object = {}) => {
  const payload = { identities: { profile: 'p1' }, scopes: [], ...claims };
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return { id, signedToken: `e30.${body}.sig`, ...extra };
};

const sso = (
  ssoSubject: string,
  ssoSessionId?: string,
  ssoProvider = 'kc',
) => ({
  ssoProvider,
  ssoSubject,
  ssoSessionId,
});

const revokedIds = () =>
  vi.mocked(revokeAccessToken).mock.calls.map(([id]) => id);

describe('revokeSsoSessions', () => {
  beforeEach(() => {
    vi.mocked(revokeAccessToken).mockReset();
    vi.mocked(accessTokensMapping.all).mockResolvedValue([
      token('laptop', sso('ada', 's1')),
      token('phone', sso('ada', 's2')),
      token('no-sid', sso('ada')),
      token('bob', sso('bob', 's3')),
      token('other-provider', sso('ada', 's1', 'okta')),
      token('password-login', {}),
      token('already-revoked', sso('ada', 's1'), { revokedAt: '2026-01-01' }),
      { id: 'unsigned' },
      { id: 'garbage', signedToken: 'not-a-jwt' },
    ] as never);
  });

  it('ends every session of the subject when there is no sid', async () => {
    await expect(revokeSsoSessions('kc', { sub: 'ada' })).resolves.toBe(3);
    expect(revokedIds()).toEqual(['laptop', 'phone', 'no-sid']);
  });

  it('ends only the named session', async () => {
    await expect(revokeSsoSessions('kc', { sid: 's1' })).resolves.toBe(1);
    expect(revokedIds()).toEqual(['laptop']);
  });

  it('with both, also ends sessions that have no sid to compare', async () => {
    await revokeSsoSessions('kc', { sub: 'ada', sid: 's1' });
    expect(revokedIds()).toEqual(['laptop', 'no-sid']);
  });

  it('ends nothing when no session matches', async () => {
    await expect(revokeSsoSessions('kc', { sub: 'eve' })).resolves.toBe(0);
    await expect(revokeSsoSessions('kc', {})).resolves.toBe(0);
  });
});
