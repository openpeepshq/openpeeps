import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { describe, expect, it, vi } from 'vitest';

let joinCondition: SQL | undefined;

vi.mock('../db/pg/client', () => ({
  pgDb: () => ({
    select: () => {
      const thenable: Record<string, unknown> = {
        then: (resolve: (rows: unknown[]) => void) =>
          Promise.resolve([]).then(resolve),
        from: () => thenable,
        innerJoin: (_table: unknown, on: SQL) => {
          joinCondition = on;
          return thenable;
        },
        where: () => Promise.resolve([]),
      };
      return thenable;
    },
  }),
}));

vi.mock('../config', () => ({
  config: async () => ({ federation: { blockedHosts: [] } }),
}));

const { listFederatedFollowerRecipients } = await import('./ingest');

describe('listFederatedFollowerRecipients', () => {
  it('joins the text follower id to the uuid profile id with a cast', async () => {
    await listFederatedFollowerRecipients('local-1');

    expect(new PgDialect().sqlToQuery(joinCondition!).sql).toBe(
      '"follows"."from_id" = "profiles"."id"::text',
    );
  });
});
