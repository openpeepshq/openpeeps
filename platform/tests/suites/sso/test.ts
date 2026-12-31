import { expect, test, type APIRequestContext } from '@playwright/test';
import { getServerInfo, loginUser } from '../../helpers/api';

// SSO OIDC logout integration test (plan testing strategy #2). Exercises the
// logout flow over real HTTP against the running server:
//   * the RP-side callback `/sso/oidc/{id}/logout` revokes the presented local
//     session token, and
//   * the OP-side front-channel end_session `/oauth/logout` only honors a
//     `post_logout_redirect_uri` that a registered OAuth client may use.
// Building the upstream end-session URL and the client's redirect to it are
// covered by unit tests, as the mock provider has no end-session endpoint.
const owner = {
  email: 'sso-owner@openpeeps.test',
  password: 'testtesttest',
};

// Revocation is enforced via the token's `jti` + a Redis bloom filter, so the
// reject may lag a beat after the revoke lands: poll the canonical enforcement
// path until it refuses rather than racing the filter. The refresh endpoint is
// used because it is the canonical path for non-delegated bearer tokens — the
// general authorization middleware treats a password session's JWT as stateless
// and only checks revocation for SSO and OAuth-delegated tokens, while `refreshSignedAccessToken`
// consults `isRevoked(jti)` for profile tokens and returns 403 once revoked.
const waitForTokenRevocation = async (
  request: APIRequestContext,
  token: string,
) => {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const refresh = await request.post('/api/openpeeps/core/v1/auth/refresh', {
      headers: { Authorization: `Bearer ${token}` },
    });
    const status = refresh.status();
    if (status === 403 || status === 401) return true;
    await new Promise((r) => setTimeout(r, 200));
  }
  return false;
};

test.describe('OIDC SSO logout', () => {
  test('logout callback revokes the presented local session token', async ({
    request,
  }) => {
    const { token } = await loginUser(request, owner.email, owner.password);
    expect(token).toBeTruthy();

    // The callback only needs the provider to exist ('mock' is seeded);
    // endSessionUrl is not consulted by the RP-side callback.
    const logout = await request.get(
      '/api/openpeeps/core/v1/sso/oidc/mock/logout',
      { headers: { Authorization: `Bearer ${token}` } },
    );
    expect(logout.ok()).toBeTruthy();
    expect((await logout.json()).revoked).toBe(true);

    // Revoking ends the local session: the token is refused by the refresh
    // endpoint (the canonical revocation-enforcing path for non-delegated
    // bearer tokens) once the revoke propagates to the bloom filter.
    const refused = await waitForTokenRevocation(request, token);
    expect(
      refused,
      'revoked token should be refused by the refresh endpoint',
    ).toBe(true);
  });

  test('unknown provider id is a 404 and revokes nothing', async ({
    request,
  }) => {
    const response = await request.get(
      '/api/openpeeps/core/v1/sso/oidc/does-not-exist/logout',
    );
    expect(response.status()).toBe(404);
  });

  test('OP-side /oauth/logout only honors a registered post-logout redirect', async ({
    request,
    baseURL,
  }) => {
    const { token } = await loginUser(request, owner.email, owner.password);

    // Register a client whose redirect URI the end-session endpoint may honor.
    // Loopback is allowed (RFC 8252) and is what a native post-logout uses.
    const registered = 'http://127.0.0.1:8080/post-logout';
    const created = await request.post(
      '/api/openpeeps/core/v1/admin/oauth/clients',
      {
        headers: { Authorization: `Bearer ${token}` },
        data: {
          name: 'sso-logout-integration',
          redirectUris: [registered],
          confidential: false,
        },
      },
    );
    expect(created.ok(), await created.text()).toBe(true);

    // The endpoint answers with a 302 to the (validated) post-logout target.
    // Playwright's `request.get` always follows redirects and rejects with
    // "Max redirect count exceeded" when `maxRedirects: 0`, so it cannot return
    // the 302 for inspection — it would chase the Location to a URL
    // (127.0.0.1:8080) that nothing in CI serves. Node's `fetch` with
    // `redirect: 'manual'` returns the 302 directly with a readable `location`
    // header, which is what these assertions need.
    const base = (baseURL ?? 'http://127.0.0.1:8080').replace(/\/+$/, '');
    const getLogout = (query: string) =>
      fetch(`${base}/oauth/logout?${query}`, { redirect: 'manual' });

    // A registered post-logout target is honored, with `state` echoed back.
    const allowed = await getLogout(
      `post_logout_redirect_uri=${encodeURIComponent(registered)}&state=xyz`,
    );
    expect(allowed.status).toBe(302);
    expect(allowed.headers.get('location')).toBe(`${registered}?state=xyz`);

    // An unregistered target is refused and falls back to the issuer root.
    const denied = await getLogout(
      'post_logout_redirect_uri=https://evil.example/cb',
    );
    expect(denied.status).toBe(302);
    expect(denied.headers.get('location')).not.toContain('evil.example');
  });
});

test.describe('OIDC SSO', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('server advertises the mock OIDC provider', async ({ request }) => {
    const info = await getServerInfo(request);
    const providers = info.sso?.oidc ?? [];
    expect(
      providers.some((provider: { id: string }) => provider.id === 'mock'),
    ).toBe(true);
  });

  test('login page shows the mock OIDC provider button', async ({
    page,
    request,
  }) => {
    const info = await getServerInfo(request);
    expect(
      info.sso?.oidc?.some(
        (provider: { id: string }) => provider.id === 'mock',
      ),
      `OIDC mock missing from /server/info: ${JSON.stringify(info.sso)}`,
    ).toBe(true);

    await page.goto('/auth/login');
    await expect(page.getByTestId('auth-login-title')).toBeVisible();
    await expect(page).toHaveURL(/\/auth\/login/);
    await expect(page.getByTestId('auth-login-oidc-mock')).toBeVisible();
  });

  test('authorize → callback establishes a session that back-channel logout ends', async ({
    page,
    baseURL,
  }) => {
    // Follow the browser OIDC redirect chain against the mock IdP.
    // Prefer commit/domcontentloaded: the SPA callback route does not need
    // a full load event, and hanging assets would otherwise false-timeout.
    await page.goto(
      `${baseURL}/api/openpeeps/core/v1/sso/oidc/mock/authorize?returnTo=/feeds/local`,
      { waitUntil: 'domcontentloaded' },
    );

    // Fallback if the mock IdP still shows interactive login/consent.
    const bodyText = await page
      .locator('body')
      .innerText()
      .catch(() => '');
    if (/login|authorize|consent|submit/i.test(bodyText)) {
      const username = page.locator('input[name="username"]');
      if (await username.isVisible().catch(() => false)) {
        await username.fill('ssooidc');
      }
      const submit = page.getByRole('button').first();
      if (await submit.isVisible().catch(() => false)) {
        await submit.click();
      }
    }

    try {
      await page.waitForURL(/\/auth\/sso\/oidc\/mock\/callback/, {
        timeout: 45_000,
        waitUntil: 'domcontentloaded',
      });
    } catch (err) {
      throw new Error(
        `SSO never reached SPA callback. currentURL=${page.url()} body=${bodyText.slice(0, 500)}`,
        { cause: err },
      );
    }

    const url = new URL(page.url());
    const token = url.searchParams.get('token');
    const error = url.searchParams.get('error');
    expect(error, `SSO callback error: ${error}`).toBeNull();
    expect(token).toBeTruthy();

    const me = await page.request.get(
      '/api/openpeeps/core/v1/profiles/current',
      { headers: { Authorization: `Bearer ${token}` } },
    );
    expect(me.ok()).toBeTruthy();
    const profile = await me.json();
    expect(profile.handle).toBeTruthy();

    // Back-channel logout: the mock provider signs a logout token for the
    // `sub` it signed in above (see docker-compose.integration.yml).
    const issuer =
      process.env.OAUTH_ISSUER_URL ?? 'http://127.0.0.1:8081/default';
    const issued = await page.request.post(`${issuer}/token`, {
      form: {
        grant_type: 'client_credentials',
        client_id: 'openpeeps-integration',
        client_secret: 'openpeeps-integration-secret',
        scope: 'backchannel-logout',
      },
    });
    const { access_token: logoutToken } = await issued.json();
    const logout = await page.request.post(
      '/api/openpeeps/core/v1/sso/oidc/mock/backchannel-logout',
      { form: { logout_token: logoutToken } },
    );
    expect(logout.ok(), await logout.text()).toBe(true);

    await expect
      .poll(
        async () =>
          (
            await page.request.get('/api/openpeeps/core/v1/profiles/current', {
              headers: { Authorization: `Bearer ${token}` },
            })
          ).status(),
        { message: 'the session should be refused right after the logout' },
      )
      .toBe(403);
  });
});
