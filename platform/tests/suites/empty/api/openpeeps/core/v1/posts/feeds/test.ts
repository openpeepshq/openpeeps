import { expect, test } from '@playwright/test';

// Black-box coverage of the feed/range query-param validation edge
// (References #2236). The common unit tests pin the Zod bounds on
// `offsetInfiniteQueryParamsSchema` / `eventRangeQueryParamsSchema`, but the
// user-visible claim — "an out-of-range offset returns Riddl's 400 'Invalid
// query', not a Postgres-caused 500" — lives one layer up, in Riddl's `parseQuery`
// plus the server's `errorEdge` normalizer. Nothing exercised that path before:
// pre-fix, a negative offset coerced, reached the handler, and 500'd end-to-end.
//
// Requested signed-out: the shared authorization middleware only loads an
// identity when a bearer token is present, so the query schema is validated
// (and 400s) before the guest reaches the Postgres read. That also guards
// against a future unvalidated `.handle()` path re-introducing the 500.
// The empty suite sharded one community per shard, so no fixture state needed.

const BASE = '/api/openpeeps/core/v1/posts/feeds';

// A negative offset on a range feed is enough to break the endpoint pre-fix;
// keep the date range valid so only the offset/limit is exercised.
const RANGE = { from: '2026-11-01T00:00:00Z', to: '2026-12-01T00:00:00Z' };

// The `errorEdge` normalizer rewrites a Riddl validation 400 to the shared wire
// contract: `success:false`, the generic "Invalid request" copy (the raw zod
// dump is not emitted), and `error.validation`/`key` (see D6). Asserting the
// 400 *plus* this body distinguishes a real validation 400 from the 500 the
// issue reports.
const INVALID_QUERY_400 = {
  success: false,
  status: 400,
  message: 'error.validation',
  errorKey: 'error.validation',
  key: 'error.validation',
};

test.describe('feeds query-param validation (References #2236)', () => {
  test('negative offset on events/jams feed → 400 Invalid query, not 500', async ({
    request,
  }) => {
    for (const feed of [
      `${BASE}/events/upcoming`,
      `${BASE}/events/past`,
      `${BASE}/events/current`,
      `${BASE}/jams/upcoming`,
      `${BASE}/jams/past`,
    ]) {
      const response = await request.get(`${feed}?offset=-5`);
      expect(
        response.status(),
        `${feed}?offset=-5 → expected 400, got ${response.status()}`,
      ).toBe(400);
      expect(await response.json()).toMatchObject(INVALID_QUERY_400);
    }
  });

  test('non-numeric offset still 400 (coerce failure, pre-existing behavior)', async ({
    request,
  }) => {
    const response = await request.get(`${BASE}/events/upcoming?offset=abc`);
    expect(response.status()).toBe(400);
    expect(await response.json()).toMatchObject(INVALID_QUERY_400);
  });

  test('out-of-range limit on events feed → 400 (limit<1 and limit>1000)', async ({
    request,
  }) => {
    for (const limit of ['0', '-1', '1001']) {
      const response = await request.get(
        `${BASE}/events/upcoming?limit=${limit}`,
      );
      expect(
        response.status(),
        `${BASE}/events/upcoming?limit=${limit} → expected 400`,
      ).toBe(400);
      expect(await response.json()).toMatchObject(INVALID_QUERY_400);
    }
  });

  test('negative offset on the calendar range feed → 400 (offset<0)', async ({
    request,
  }) => {
    const qs = new URLSearchParams({
      from: RANGE.from,
      to: RANGE.to,
      offset: '-5',
    });
    const response = await request.get(`${BASE}/events/range?${qs.toString()}`);
    expect(response.status()).toBe(400);
    expect(await response.json()).toMatchObject(INVALID_QUERY_400);
  });

  test('negative limit on the calendar range feed → 400 (the issue side-note)', async ({
    request,
  }) => {
    const qs = new URLSearchParams({
      from: RANGE.from,
      to: RANGE.to,
      limit: '-1',
    });
    const response = await request.get(`${BASE}/events/range?${qs.toString()}`);
    expect(response.status()).toBe(400);
    expect(await response.json()).toMatchObject(INVALID_QUERY_400);
  });
});
