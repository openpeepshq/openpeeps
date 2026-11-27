import { expect, test, type APIRequestContext } from '@playwright/test';
import {
  apiHeaders,
  getAdminConfig,
  loginUser,
  patchAdminConfig,
  registerUser,
  uniqueHandle,
} from '../../../../../../../../../helpers/api';

const OWNER_EMAIL = 'test@test.com';
const OWNER_PASSWORD = 'testtest';

/** A valid HTTP URL pointing at a port nothing listens on, so the probe fails fast. */
const UNREACHABLE_EMBEDDING = 'http://127.0.0.1:1/v1';

const PROBE_KEYS = [
  'embedding',
  'transcription',
  'sentiment',
  'language',
  'rag',
  'topics',
] as const;

const allOff = (report: Record<string, unknown>) =>
  PROBE_KEYS.every((key) => report[key] === 'off');

const pollProbe = async (
  request: APIRequestContext,
  ownerToken: string,
  predicate: (report: Record<string, unknown>) => boolean,
) => {
  const deadline = Date.now() + 20_000;
  let last: Record<string, unknown> = {};
  while (Date.now() < deadline) {
    const response = await request.get(
      '/api/openpeeps/core/v1/admin/diagnostics/ai',
      { headers: apiHeaders(ownerToken) },
    );
    if (response.ok()) {
      last = await response.json();
      if (predicate(last)) return last;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(
    `AI probe never reached the expected state; last report: ${JSON.stringify(last)}`,
  );
};

test.describe('admin AI diagnostics', () => {
  test('requires the core-config-read capability', async ({ request }) => {
    const unauthenticated = await request.get(
      '/api/openpeeps/core/v1/admin/diagnostics/ai',
    );
    expect(
      unauthenticated.status(),
      'unauthenticated request must be rejected',
    ).toBe(401);

    const handle = uniqueHandle('ai');
    const { token } = await registerUser(request, {
      handle,
      email: `${handle}@openpeeps.test`,
      password: 'testtest12',
    });
    const forbidden = await request.get(
      '/api/openpeeps/core/v1/admin/diagnostics/ai',
      { headers: apiHeaders(token) },
    );
    expect(forbidden.status()).toBe(403);
  });

  test('reports every probe off with the default config', async ({
    request,
  }) => {
    const { token: ownerToken } = await loginUser(
      request,
      OWNER_EMAIL,
      OWNER_PASSWORD,
    );

    const response = await request.get(
      '/api/openpeeps/core/v1/admin/diagnostics/ai',
      { headers: apiHeaders(ownerToken) },
    );
    expect(response.status()).toBe(200);
    expect(allOff(await response.json())).toBe(true);

    const config = await getAdminConfig(request, ownerToken, 'openpeeps', 'ai');
    expect(config.embedding.endpoint).toBe('');
    expect(config.rag_enabled).toBe(false);
  });

  test('embedding probe fails with an unreachable endpoint, then recovers', async ({
    request,
  }) => {
    const { token: ownerToken } = await loginUser(
      request,
      OWNER_EMAIL,
      OWNER_PASSWORD,
    );

    await patchAdminConfig(request, ownerToken, 'openpeeps', 'ai', {
      embedding: {
        endpoint: UNREACHABLE_EMBEDDING,
        credential: 'test-credential',
        model: 'test-model',
      },
    });
    try {
      const report = await pollProbe(
        request,
        ownerToken,
        (r) => r.embedding === 'failed',
      );
      // The feature flags stay off while the embedding probe is not healthy.
      expect(report.rag).toBe('off');
      expect(report.topics).toBe('off');
    } finally {
      // `updateConfigValues` merges, so empty strings overwrite the override.
      await patchAdminConfig(request, ownerToken, 'openpeeps', 'ai', {
        embedding: { endpoint: '', credential: '', model: '' },
      });
    }
    // Leaving the suite behind the state later tests assume (every probe off).
    await pollProbe(request, ownerToken, allOff);
  });
});
