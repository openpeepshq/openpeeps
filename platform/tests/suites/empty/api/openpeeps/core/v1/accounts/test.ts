import { expect, test, type APIRequestContext } from '@playwright/test';
import { findAccountByEmail } from '@openpeepshq/core/accounts';
import {
  apiHeaders,
  registerUser,
  uniqueHandle,
} from '../../../../../../../helpers/api';

// Integration coverage for the self-delete endpoint
// (`DELETE /accounts/current`, issue #1766). This is the only layer that
// exercises Riddl's real DELETE handling end to end: the server's body parser
// treats DELETE as bodyless, so the handler must read `event.request` itself.
// The unit suite pins the handler logic in isolation (with a simulated
// Riddl call); these tests pin that the deployed behavior — the 401/400/403/200
// contract and the account-intact-on-failure guarantee — holds against a live
// server and database.

const SELF_DELETE = '/api/openpeeps/core/v1/accounts/current';

const registerSelfDeleteUser = async (request: APIRequestContext) => {
  const handle = uniqueHandle('del');
  const email = `${handle}@openpeeps.test`;
  const password = 'testtest12';
  const registered = await registerUser(request, { handle, email, password });
  return { email, password, token: registered.token };
};

// A follow-up GET with the same token: 200 + same email means the account is
// still intact; 401 means it is gone (the token no longer resolves).
const getCurrentAccount = async (request: APIRequestContext, token: string) => {
  const response = await request.get(SELF_DELETE, {
    headers: apiHeaders(token),
  });
  let email: string | null = null;
  if (response.ok()) {
    const json = (await response.json()) as { email?: unknown };
    if (typeof json.email === 'string') email = json.email;
  }
  return { status: response.status(), email };
};

test.describe('DELETE /accounts/current (self-delete)', () => {
  test('returns 401 when unauthenticated', async ({ request }) => {
    const response = await request.delete(SELF_DELETE, {
      data: { password: 'anything' },
    });
    expect(response.status()).toBe(401);
  });

  test('returns 400 for a missing or malformed body and leaves the account intact', async ({
    request,
  }) => {
    const user = await registerSelfDeleteUser(request);

    const noBody = await request.delete(SELF_DELETE, {
      headers: apiHeaders(user.token),
    });
    expect(noBody.status()).toBe(400);
    expect(await noBody.text()).toContain('validation.bodyRequired');

    // A `Buffer` body sends raw bytes; a string `data` under the JSON
    // content-type that apiHeaders sets would be JSON-stringified into a
    // *valid* JSON string (`"not-json"`), which parses and then fails the
    // object schema instead of the JSON branch. Riddl treats DELETE as
    // bodyless and returns `{}` without reading the body, so the handler's
    // own `JSON.parse` is the only place this is rejected — exactly the
    // code path under test.
    const malformed = await request.delete(SELF_DELETE, {
      headers: apiHeaders(user.token),
      data: Buffer.from('not-json'),
    });
    expect(malformed.status()).toBe(400);
    expect(await malformed.text()).toContain('validation.invalidJson');

    const intact = await getCurrentAccount(request, user.token);
    expect(intact.status).toBe(200);
    expect(intact.email).toBe(user.email);
  });

  test('returns 403 for a wrong password and leaves the account intact', async ({
    request,
  }) => {
    const user = await registerSelfDeleteUser(request);

    const wrong = await request.delete(SELF_DELETE, {
      headers: apiHeaders(user.token),
      data: { password: 'wrong-password' },
    });
    expect(wrong.status()).toBe(403);
    const wrongText = await wrong.text();
    expect(wrongText).toContain('auth.login.invalidCredentials');
    // Assert the full error envelope: the edge normalizer emits
    // `apiErrorResponseBodySchema` (`success`, `message`, `errorKey`) plus
    // the transition fields the existing clients still read (`status`, and
    // the legacy `key` mirror of `errorKey` — see `#lib/errorEdge`).
    const wrongJson: unknown = JSON.parse(wrongText);
    expect(wrongJson).toEqual({
      success: false,
      status: 403,
      message: 'auth.login.invalidCredentials',
      errorKey: 'auth.login.invalidCredentials',
      key: 'auth.login.invalidCredentials',
    });

    const intact = await getCurrentAccount(request, user.token);
    expect(intact.status).toBe(200);
    expect(intact.email).toBe(user.email);
  });

  test('returns 200 for the correct password and deletes the account', async ({
    request,
  }) => {
    const user = await registerSelfDeleteUser(request);

    const deleted = await request.delete(SELF_DELETE, {
      headers: apiHeaders(user.token),
      data: { password: user.password },
    });
    expect(deleted.status()).toBe(200);
    expect(await deleted.json()).toEqual({ success: true });

    // The account is hard-deleted: the same token can no longer resolve it.
    const gone = await getCurrentAccount(request, user.token);
    expect(gone.status).toBe(401);
    expect(await findAccountByEmail(user.email)).toBeFalsy();
  });
});
