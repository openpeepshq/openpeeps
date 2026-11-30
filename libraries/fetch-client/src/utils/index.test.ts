/**
 * Unit tests for `stringifyValues`.
 *
 * Regression test for #373: hooks pass optional query params as `undefined`
 * (e.g. the audit-log page's unset `before`/`beforeId`/`actor` filters).
 * Before the fix, `String(undefined)` produced the literal "undefined", which
 * the endpoint's query schema rejects with a 400.
 */
import { describe, expect, it } from 'vitest';
import { stringifyValues } from './index';

describe('stringifyValues', () => {
  it('stringifies string and number values', () => {
    expect(
      stringifyValues({ actor: 'ada', limit: 100, beforeId: 'abc-123' }),
    ).toEqual({ actor: 'ada', limit: '100', beforeId: 'abc-123' });
  });

  it('omits undefined values instead of serializing them as "undefined"', () => {
    expect(
      stringifyValues({
        before: undefined,
        beforeId: undefined,
        limit: 100,
        actor: undefined,
        targetType: 'profile',
      }),
    ).toEqual({ limit: '100', targetType: 'profile' });
  });

  it('returns undefined for an unset source', () => {
    expect(stringifyValues(undefined)).toBeUndefined();
  });

  it('returns an empty object for an empty source', () => {
    expect(stringifyValues({})).toEqual({});
  });
});
