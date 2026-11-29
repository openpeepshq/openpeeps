import { HANDLE_RESERVED_MESSAGE } from '@openpeepshq/common';
import { describe, expect, it } from 'vitest';
import { apiErrorKey } from '../apiErrorMessage';

describe('apiErrorKey', () => {
  it('extracts the wire candidate from each position', () => {
    // Key-only errors (the dominant server style, e.g.
    // `conflict('groups.handleExists')`) carry no `message` at all.
    expect(apiErrorKey({ key: 'groups.handleExists' })).toBe(
      'groups.handleExists',
    );
    expect(apiErrorKey({ errorKey: 'error.emailAlreadyTaken' })).toBe(
      'error.emailAlreadyTaken',
    );
    expect(apiErrorKey({ message: 'boom' })).toBe('boom');
    expect(apiErrorKey(new Error('boom'))).toBe('boom');
    expect(apiErrorKey({ error: { key: 'some.key' } })).toBe('some.key');
    expect(apiErrorKey({ error: { message: 'boom' } })).toBe('boom');
  });

  it('returns empty for shapes without a string candidate', () => {
    expect(apiErrorKey(undefined)).toBe('');
    expect(apiErrorKey(null)).toBe('');
    expect(apiErrorKey(42)).toBe('');
    expect(apiErrorKey({ status: 422 })).toBe('');
    expect(apiErrorKey({ status: 422, key: 123 })).toBe('');
  });

  it('pins the reserved-handle sentinel through the 422 wire shape', () => {
    // `forbiddenHandles` throws `unprocessableRequest(HANDLE_RESERVED_MESSAGE)`;
    // Riddl serializes it to `{ status: 422, message: 'Handle is reserved' }`.
    // The sentinel comparison must use the extracted candidate, because the
    // thrown object the client rethrows has no guaranteed `message` position
    // (a key-only body yields `undefined` for `(err as Error).message`,
    // which is what made the reserved-handle branch dead before the
    // #1992 migration).
    const wire422 = { status: 422, message: HANDLE_RESERVED_MESSAGE };
    expect(apiErrorKey(wire422)).toBe(HANDLE_RESERVED_MESSAGE);
    // The same constant arrives nested under `error` on the fetch-client
    // resolver path.
    expect(apiErrorKey({ error: { message: HANDLE_RESERVED_MESSAGE } })).toBe(
      HANDLE_RESERVED_MESSAGE,
    );
  });
});
