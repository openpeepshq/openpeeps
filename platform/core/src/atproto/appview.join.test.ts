import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { describe, expect, it, vi } from 'vitest';

// `getAuthorFeed` joins `at_records.post_id` (text) to `posts.id` (uuid).
// The AppView suite mocks the join away, so this pins the generated SQL.
let joinCondition: SQL | undefined;
let selectCalls = 0;

const profile = {
  id: 'prof-1',
  did: 'did:web:community.example:atproto:users:alice',
  handle: 'alice',
  atHandle: 'alice.community.example',
  body: {},
};

vi.mock('../db/pg/client', () => ({
  pgDb: () => ({
    select: () => {
      selectCalls += 1;
      const rows = selectCalls === 1 ? [profile] : [];
      const thenable: Record<string, unknown> = {
        then: (resolve: (value: unknown) => void) =>
          Promise.resolve(rows).then(resolve),
        from: () => thenable,
        innerJoin: (_table: unknown, on: SQL) => {
          joinCondition = on;
          return thenable;
        },
        where: () => thenable,
        orderBy: () => thenable,
        limit: () => Promise.resolve(rows),
      };
      return thenable;
    },
  }),
}));

const { getAuthorFeed } = await import('./appview');

describe('getAuthorFeed', () => {
  it('joins the text record post id to the uuid post id with a cast', async () => {
    await getAuthorFeed(profile.did);

    expect(new PgDialect().sqlToQuery(joinCondition!).sql).toContain(
      '"at_records"."post_id" = "posts"."id"::text',
    );
  });
});
