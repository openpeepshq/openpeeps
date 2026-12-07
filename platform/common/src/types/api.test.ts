import { describe, expect, it } from 'vitest';
import {
  EVENT_RANGE_DEFAULT_LIMIT,
  eventRangeQueryParamsSchema,
  excludeTypesQuerySchema,
  offsetInfiniteQueryParamsSchema,
  searchResultCountsQuerySchema,
} from './api';

// The comma-joined `excludeTypes` contract bridges the fetch client (which can
// only send string|number query params) and the two server endpoints that
// consume it (the notifications feed `GET` and the mark-all-seen `PUT`); the
// endpoints re-export this exact schema, so pinning the split/filter behavior
// here covers the parsing both of them apply.
describe('excludeTypesQuerySchema', () => {
  it('splits a comma-joined list', () => {
    expect(excludeTypesQuerySchema.parse('repost,poll_vote')).toEqual([
      'repost',
      'poll_vote',
    ]);
  });

  it('drops empty segments from trailing/double commas', () => {
    expect(excludeTypesQuerySchema.parse('repost,,poll_vote,')).toEqual([
      'repost',
      'poll_vote',
    ]);
  });

  it('parses the empty string to an empty list (exclude nothing)', () => {
    expect(excludeTypesQuerySchema.parse('')).toEqual([]);
  });

  it('is optional', () => {
    expect(excludeTypesQuerySchema.parse(undefined)).toBeUndefined();
  });

  it('rejects non-string input', () => {
    expect(() => excludeTypesQuerySchema.parse(42)).toThrow();
  });

  it('is idempotent: re-parsing the result (array) keeps it stable', () => {
    // Riddl validates the query before the handler, and the handlers
    // re-parse the already-parsed value — so the second pass must accept the
    // array the first pass produced. This is what 500'd before the schema
    // learned to accept its own output.
    expect(excludeTypesQuerySchema.parse(['repost', 'poll_vote'])).toEqual([
      'repost',
      'poll_vote',
    ]);
    expect(
      excludeTypesQuerySchema.parse(
        excludeTypesQuerySchema.parse('repost,poll_vote'),
      ),
    ).toEqual(['repost', 'poll_vote']);
    expect(
      excludeTypesQuerySchema.parse(excludeTypesQuerySchema.parse('')),
    ).toEqual([]);
  });
});

// Feed and search endpoints pipe offset/limit straight into SQL LIMIT/OFFSET.
// Unvalidated values reached Postgres and 500'd the request (issue #2236);
// these bounds turn them into Riddl's 400 "Invalid query" instead.
describe('offsetInfiniteQueryParamsSchema', () => {
  it('accepts valid offset/limit (string coercion still works)', () => {
    expect(offsetInfiniteQueryParamsSchema.parse({ offset: '5' })).toEqual({
      offset: 5,
      limit: 100,
    });
    expect(
      offsetInfiniteQueryParamsSchema.parse({ offset: 0, limit: '100' }),
    ).toEqual({ offset: 0, limit: 100 });
  });

  it('applies the server-side defaults when omitted', () => {
    expect(offsetInfiniteQueryParamsSchema.parse({})).toEqual({
      offset: 0,
      limit: 100,
    });
  });

  it('rejects a negative offset with a validation error', () => {
    expect(() =>
      offsetInfiniteQueryParamsSchema.parse({ offset: -5 }),
    ).toThrow();
  });

  it('rejects a non-positive or oversized limit', () => {
    expect(() =>
      offsetInfiniteQueryParamsSchema.parse({ limit: -1 }),
    ).toThrow();
    expect(() => offsetInfiniteQueryParamsSchema.parse({ limit: 0 })).toThrow();
    expect(() =>
      offsetInfiniteQueryParamsSchema.parse({ limit: 2000 }),
    ).toThrow();
  });

  it('rejects non-integer offset/limit', () => {
    expect(() =>
      offsetInfiniteQueryParamsSchema.parse({ offset: 1.5 }),
    ).toThrow();
    expect(() =>
      offsetInfiniteQueryParamsSchema.parse({ limit: 2.5 }),
    ).toThrow();
  });
});

describe('eventRangeQueryParamsSchema', () => {
  const base = {
    from: '2026-11-01T00:00:00Z',
    to: '2026-12-01T00:00:00Z',
  };

  it('accepts valid bounds, coerces strings, and applies defaults', () => {
    expect(eventRangeQueryParamsSchema.parse({ ...base, offset: '5' })).toEqual(
      { ...base, offset: 5, limit: EVENT_RANGE_DEFAULT_LIMIT },
    );
    expect(eventRangeQueryParamsSchema.parse(base)).toEqual({
      ...base,
      offset: 0,
      limit: EVENT_RANGE_DEFAULT_LIMIT,
    });
  });

  it('rejects negative offset / non-positive / oversized / fractional limit', () => {
    expect(() =>
      eventRangeQueryParamsSchema.parse({ ...base, offset: -5 }),
    ).toThrow();
    expect(() =>
      eventRangeQueryParamsSchema.parse({ ...base, limit: -1 }),
    ).toThrow();
    expect(() =>
      eventRangeQueryParamsSchema.parse({ ...base, limit: 0 }),
    ).toThrow();
    expect(() =>
      eventRangeQueryParamsSchema.parse({ ...base, limit: 1.5 }),
    ).toThrow();
    expect(() =>
      eventRangeQueryParamsSchema.parse({ ...base, limit: 2000 }),
    ).toThrow();
  });
});

// The `search/counts` endpoint validates only the query string (the handler
// returns whole-search counts and ignores paging params), so pin the q-only
// schema's `min(3)` floor here, at the same layer the other bounds are pinned
// (issue #2236, review follow-up).
describe('searchResultCountsQuerySchema', () => {
  it('accepts a valid query string', () => {
    expect(searchResultCountsQuerySchema.parse({ q: 'abc' })).toEqual({
      q: 'abc',
    });
  });

  it('rejects a query shorter than 3 characters', () => {
    expect(() => searchResultCountsQuerySchema.parse({ q: 'ab' })).toThrow();
    expect(() => searchResultCountsQuerySchema.parse({ q: '' })).toThrow();
  });
});
