import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RequestEvent } from '@riddl/core';

// Unit test of the self-delete endpoint (`DELETE /accounts/current`,
// issue #1766). The handler's own branch logic (auth guard, body parsing,
// password re-authentication gate, and the delete sequence) runs unmocked;
// only the external boundaries — auth context, the DB-backed
// account/profile deletions, and the audit write — are mocked. A full
// Playwright run against a live Postgres is out of scope for the unit suite.
//
// The password is sent through a real `Request` body (with a JSON
// content-type), not via the `body` field of the handle call. Riddl's body
// parser treats DELETE as bodyless and returns `{}` without reading the
// request, so `body.password` would always be `undefined` (the regression
// behind the 500s on test34). Passing the body through the request is what
// exercises the path that actually reaches `checkPassword`.
const {
  ensureAccount,
  checkPassword,
  deleteAccount,
  deleteProfile,
  findProfile,
  auditAction,
} = vi.hoisted(() => ({
  ensureAccount: vi.fn(),
  checkPassword: vi.fn(),
  deleteAccount: vi.fn(),
  deleteProfile: vi.fn(),
  findProfile: vi.fn(),
  auditAction: vi.fn(),
}));

vi.mock('#lib/auth', () => ({ ensureAccount }));
vi.mock('#lib/audit', () => ({ auditAction }));
vi.mock('@openpeepshq/core/accounts', () => ({
  checkPassword,
  deleteAccount,
}));
vi.mock('@openpeepshq/core/profiles', () => ({
  deleteProfile,
  findProfile,
}));

import {
  apiEndpoint,
  Input,
} from '../../api/openpeeps/core/v1/accounts/current/DELETE';

const account = { id: 'account-1', email: 'me@example.com', profiles: [] } as {
  id: string;
  email: string;
  profiles: Array<{ id: string }>;
};

// Riddl calls `parseQuery` for every request (including DELETE) before the
// handler, so the test event needs a request with a real url.
const baseRequest = () =>
  new Request('http://localhost/api/openpeeps/core/v1/accounts/current', {
    method: 'DELETE',
    headers: { 'content-type': 'application/json' },
  });

const withAccount = (
  currentProfile?: Record<string, unknown>,
  bodyText?: string,
): RequestEvent => {
  const request =
    bodyText === undefined
      ? baseRequest()
      : new Request('http://localhost/api/openpeeps/core/v1/accounts/current', {
          method: 'DELETE',
          headers: { 'content-type': 'application/json' },
          body: bodyText,
        });
  return {
    request,
    context: { currentAccount: account, currentProfile },
  } as RequestEvent;
};

// The handle call mirrors Riddl: `body` is whatever `parseBody` returns for
// the request (which, for DELETE, is `{}` — the body is on the request).
const call = (event: RequestEvent) =>
  apiEndpoint.handle({
    body: {},
    query: {},
    param: {},
    event,
  });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(ensureAccount).mockReturnValue(account as never);
  vi.mocked(checkPassword).mockResolvedValue(true);
  vi.mocked(deleteAccount).mockResolvedValue(undefined);
  vi.mocked(deleteProfile).mockResolvedValue(undefined);
  vi.mocked(findProfile).mockResolvedValue(null);
  vi.mocked(auditAction).mockReturnValue(undefined);
  account.profiles = [];
});

describe('DELETE /accounts/current (self-delete, issue #1766)', () => {
  it('requires a password string in the request body', () => {
    expect(Input.safeParse({ password: 'secret' }).success).toBe(true);
    expect(Input.safeParse({}).success).toBe(false);
    expect(Input.safeParse({ password: 42 }).success).toBe(false);
  });

  it('401s when there is no authenticated account (cannot self-delete)', async () => {
    vi.mocked(ensureAccount).mockImplementation(() => {
      throw Object.assign(new Error('Authentication needed'), {
        __HTTP_ERROR__: true,
        status: 401,
      });
    });
    await expect(
      call(
        withAccount(
          { id: 'profile-1' },
          JSON.stringify({ password: 'secret' }),
        ),
      ),
    ).rejects.toMatchObject({
      __HTTP_ERROR__: true,
      status: 401,
    });
    expect(checkPassword).not.toHaveBeenCalled();
    expect(deleteAccount).not.toHaveBeenCalled();
  });

  it('rejects a wrong password with 403 without deleting anything', async () => {
    vi.mocked(checkPassword).mockResolvedValue(false);
    // Same envelope as the login rejection: dot-key message plus the
    // `errorKey` the client resolves (`forbidden` alone would omit it).
    await expect(
      call(
        withAccount({ id: 'profile-1' }, JSON.stringify({ password: 'wrong' })),
      ),
    ).rejects.toMatchObject({
      __HTTP_ERROR__: true,
      status: 403,
      message: 'auth.login.invalidCredentials',
      errorKey: 'auth.login.invalidCredentials',
    });
    // The password reached checkPassword from the request body.
    expect(checkPassword).toHaveBeenCalledWith(account, 'wrong');
    expect(deleteAccount).not.toHaveBeenCalled();
    expect(deleteProfile).not.toHaveBeenCalled();
    // The audit contract is only successful deletes — a rejected
    // re-authentication writes no audit entry either.
    expect(auditAction).not.toHaveBeenCalled();
  });

  it('leaves the account intact when checkPassword rejects (bcrypt failure)', async () => {
    // A corrupt hash makes bcrypt compare throw rather than return false;
    // the destructive calls must still never run because they are only
    // reached after re-authentication succeeds.
    vi.mocked(checkPassword).mockRejectedValue(
      new Error('bcrypt compare failed'),
    );
    await expect(
      call(
        withAccount({ id: 'profile-1' }, JSON.stringify({ password: 'any' })),
      ),
    ).rejects.toThrow('bcrypt compare failed');
    expect(deleteAccount).not.toHaveBeenCalled();
    expect(deleteProfile).not.toHaveBeenCalled();
    expect(auditAction).not.toHaveBeenCalled();
  });

  it('rejects a missing password with 400, not 500 (DELETE body is read manually)', async () => {
    // Regression: Riddl does not parse DELETE bodies, so the old code passed
    // `undefined` to checkPassword (bcrypt throws) and the missing password
    // surfaced as a 500 instead of a validation 400.
    await expect(call(withAccount({ id: 'profile-1' }))).rejects.toMatchObject({
      __HTTP_ERROR__: true,
      status: 400,
    });
    expect(checkPassword).not.toHaveBeenCalled();
    expect(deleteAccount).not.toHaveBeenCalled();
    // No delete attempt, no audit entry: a missing password writes nothing.
    expect(auditAction).not.toHaveBeenCalled();
  });

  it('rejects an empty object body {} with 400 (password field is required)', async () => {
    // Both missing body and empty object body should be rejected — the schema
    // requires a `password` field. This ensures both paths are handled correctly.
    await expect(
      call(withAccount({ id: 'profile-1' }, '{}')),
    ).rejects.toMatchObject({
      __HTTP_ERROR__: true,
      status: 400,
    });
    expect(checkPassword).not.toHaveBeenCalled();
    expect(deleteAccount).not.toHaveBeenCalled();
    // No delete attempt, no audit entry: an empty object writes nothing.
    expect(auditAction).not.toHaveBeenCalled();
  });

  it('rejects a malformed (non-JSON) body with 400', async () => {
    await expect(
      call(withAccount({ id: 'profile-1' }, 'not-json')),
    ).rejects.toMatchObject({
      __HTTP_ERROR__: true,
      status: 400,
    });
    expect(checkPassword).not.toHaveBeenCalled();
    expect(deleteAccount).not.toHaveBeenCalled();
    // No delete attempt, no audit entry: a malformed body writes nothing.
    expect(auditAction).not.toHaveBeenCalled();
  });

  it("deletes the caller's account and the profile the session acts as", async () => {
    account.profiles = [{ id: 'profile-1' }, { id: 'profile-2' }];
    vi.mocked(findProfile).mockResolvedValue({ id: 'profile-1' } as never);
    await expect(
      call(
        withAccount(
          { id: 'profile-1' },
          JSON.stringify({ password: 'secret' }),
        ),
      ),
    ).resolves.toEqual({ success: true });

    // Scoping: exactly the authenticated account, never a different one.
    expect(ensureAccount).toHaveBeenCalled();
    expect(checkPassword).toHaveBeenCalledWith(account, 'secret');
    expect(deleteAccount).toHaveBeenCalledTimes(1);
    expect(deleteAccount).toHaveBeenCalledWith(account);
    // The profile targeted by the delete is the one the session acts as —
    // not an arbitrary entry of the caller's controlled-profile list.
    expect(findProfile).toHaveBeenCalledWith('profile-1');
    expect(deleteProfile).toHaveBeenCalledWith('profile-1');
    // The act is recorded for admins to review afterwards.
    expect(auditAction).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({
        action: 'account.selfDelete',
        targetType: 'account',
        targetId: 'account-1',
      }),
    );
  });

  it('does not delete a non-current profile of the same account', async () => {
    // The `controls` edge is many-to-many: this account controls two
    // profiles, and the session acts as the second one. The destructive
    // path must target only the current profile, whatever the ordering of
    // `account.profiles` (first entry here is the non-current one).
    account.profiles = [{ id: 'profile-other' }, { id: 'profile-current' }];
    vi.mocked(findProfile).mockImplementation(async (id: string) =>
      id === 'profile-current' ? ({ id: 'profile-current' } as never) : null,
    );
    await expect(
      call(
        withAccount(
          { id: 'profile-current' },
          JSON.stringify({ password: 'secret' }),
        ),
      ),
    ).resolves.toEqual({ success: true });

    expect(deleteAccount).toHaveBeenCalledWith(account);
    expect(findProfile).toHaveBeenCalledTimes(1);
    expect(findProfile).toHaveBeenCalledWith('profile-current');
    expect(deleteProfile).toHaveBeenCalledTimes(1);
    expect(deleteProfile).toHaveBeenCalledWith('profile-current');
    expect(deleteProfile).not.toHaveBeenCalledWith('profile-other');
  });

  it('deletes the account even when it has no profile yet', async () => {
    vi.mocked(findProfile).mockResolvedValue(null);
    await expect(
      call(withAccount(undefined, JSON.stringify({ password: 'secret' }))),
    ).resolves.toEqual({ success: true });
    expect(deleteAccount).toHaveBeenCalledWith(account);
    expect(deleteProfile).not.toHaveBeenCalled();
  });
});
