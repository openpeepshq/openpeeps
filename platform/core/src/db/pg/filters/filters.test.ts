import { describe, expect, it } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQLWrapper } from 'drizzle-orm';
import {
  combine,
  createdAtBetween,
  edgeFilters,
  eventTimeFilters,
  groupFilters,
  isSqlFilter,
  notificationFilters,
  postFilters,
  profileFilters,
} from './index';
import { entries } from '../schema/edges';

const dialect = new PgDialect();

const flattenSql = (value: SQLWrapper): string => {
  const query = dialect.sqlToQuery(value.getSQL());
  return `${query.sql} ${JSON.stringify(query.params)}`;
};

describe('pg filters', () => {
  it('wraps SQL in SqlFilter', () => {
    const filter = postFilters.notDirect();
    expect(isSqlFilter(filter)).toBe(true);
    expect(filter.where).toBeDefined();
  });

  it('builds compound filters with sql and legacy matchers', () => {
    const filter = combine.or(postFilters.hasJam(), {
      matches: { visibility: 'public' },
    });
    expect(filter).toEqual({
      operator: '||',
      predicates: [postFilters.hasJam(), { matches: { visibility: 'public' } }],
    });
  });

  it('matches handles in any capitalization, never on other servers', () => {
    expect(flattenSql(groupFilters.handle('Club').where)).toBe(
      'lower("groups"."handle") = lower($1) ["Club"]',
    );
    const rendered = flattenSql(profileFilters.localHandle('Maya').where);
    expect(rendered).toContain('lower("profiles"."handle") = lower($1)');
    expect(rendered).toContain('"profiles"."type" <> $2');
    expect(rendered).toContain('["Maya","federated"]');
  });

  it('builds createdAtBetween ranges', () => {
    const start = new Date('2026-01-01T00:00:00.000Z');
    const end = new Date('2026-02-01T00:00:00.000Z');
    const filter = createdAtBetween(entries, start, end);
    expect(isSqlFilter(filter)).toBe(true);
    expect(filter?.where).toBeDefined();
  });

  it('treats a missing end as one hour after start for current events', () => {
    const now = '2026-08-25T12:00:00.000Z';
    const rendered = flattenSql(eventTimeFilters.current(now).where);
    expect(rendered).toContain("interval '1 hour'");
    expect(rendered).toContain(now);
    expect(rendered).not.toMatch(/->'end' IS NULL/);
  });

  it('exposes domain-specific helpers', () => {
    expect(profileFilters.notGuest().kind).toBe('sql');
    expect(notificationFilters.unseen().kind).toBe('sql');
    expect(edgeFilters.entryType('create').kind).toBe('sql');
    expect(eventTimeFilters.upcoming().kind).toBe('sql');
    expect(postFilters.replyCountZero().kind).toBe('sql');
    expect(postFilters.notReply().kind).toBe('sql');
    expect(postFilters.creatorId('profile-id').kind).toBe('sql');
  });

  it('excludes notification types with a NOT IN on the JSONB body', () => {
    // The same predicate the feed's `excludeTypes` and "mark all as seen"
    // (setAllSeen) apply over `body ->> 'type'`, using real type keys.
    const rendered = flattenSql(
      notificationFilters.typesNotIn(['repost', 'pollVote']).where!,
    );
    expect(rendered).toMatch(/not in/i);
    expect(rendered).toContain("->> 'type'");
    expect(rendered).toContain('repost');
    expect(rendered).toContain('pollVote');
    // An empty list is a no-op, matching the sibling array filters.
    expect(notificationFilters.typesNotIn([])).toBeUndefined();
  });

  it('excludes blocked creators and profile ids', () => {
    const creatorFilter = postFilters.notCreatorIn(['blocked-1', 'blocked-2']);
    expect(creatorFilter).toBeDefined();
    const rendered = flattenSql(creatorFilter!.where);
    expect(rendered).toContain('creator_id');
    expect(rendered).toContain('blocked-1');
    expect(postFilters.notCreatorIn([])).toBeUndefined();
    expect(profileFilters.notIdIn([])).toBeUndefined();
    expect(profileFilters.notIdIn(['p1'])?.kind).toBe('sql');
  });

  it('only hides profiles that explicitly opt out of the member directory', () => {
    const rendered = flattenSql(profileFilters.discoverable().where);
    expect(rendered).toContain("->>'discoverable'");
    expect(rendered).toContain('is null');
    expect(rendered).toContain("'false'");
  });

  it('excludes replies with a NOT EXISTS on reply_to', () => {
    const rendered = flattenSql(postFilters.notReply().where);
    expect(rendered).toContain('NOT EXISTS');
    expect(rendered).toContain('"reply_to"');
    expect(rendered).toContain('"from_id"');
  });

  it('pages activity feeds with last_activity_at then id', () => {
    const rendered = flattenSql(
      postFilters.afterActivity({
        id: '11111111-1111-4111-8111-111111111111',
        lastActivityAt: '2026-09-01T12:00:00.000Z',
      }).where,
    );
    expect(rendered).toContain('last_activity_at');
    expect(rendered).toContain('2026-09-01T12:00:00.000Z');
    expect(rendered).toContain('11111111-1111-4111-8111-111111111111');
  });

  it('looks up last_activity_at when the cursor is id-only', () => {
    const rendered = flattenSql(
      postFilters.afterActivity({
        id: '11111111-1111-4111-8111-111111111111',
      }).where,
    );
    expect(rendered).toContain('SELECT p2.last_activity_at');
  });

  it('builds my-feed membership and following checks entirely in SQL', () => {
    const rendered = flattenSql(
      postFilters.myFeed(
        'current-profile',
        ['followed-profile'],
        ['joined-group'],
      ).where,
    );

    expect(rendered).toContain('"posts"."creator_id"');
    expect(rendered).toContain('EXISTS (SELECT 1 FROM "post_groups"');
    expect(rendered).toContain('"posts"."id"::text');
    expect(rendered).toContain('"post_groups"."from_id"');
    expect(rendered).toContain('"post_groups"."to_id"');
    expect(rendered).toContain('current-profile');
    expect(rendered).toContain('followed-profile');
    expect(rendered).toContain('joined-group');
  });
});
