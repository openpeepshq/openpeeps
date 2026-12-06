import { describe, expect, it } from 'vitest';
import type { OpenpeepsError } from '@openpeepshq/common/types';
import {
  authNeeded,
  badRequest,
  errorSpec,
  forbidden,
  fromOpenpeepsError,
  rethrowIfOpenpeepsError,
} from '#lib/errors';

// `fromOpenpeepsError` maps the core OpenpeepsError shape onto Riddl's HTTP
// error. The contract pinned here: the response keeps BOTH the
// human-readable `message` and the machine-readable `key` (the `errorKey`),
// so the client's `errorKey ?? key` mapping works for the rethrow path, not
// only the fresh-throw path (see the guest 401 contract).

const allPeepError = (data: {
  code?: OpenpeepsError['code'];
  errorKey: string;
  message?: string;
}) => ({ __allPeepError__: true, ...data }) as OpenpeepsError;

type HttpError = {
  status: number;
  message: string;
  key?: string;
  errorKey?: string;
  parameters?: Record<string, unknown>;
  __HTTP_ERROR__?: boolean;
};

describe('fromOpenpeepsError', () => {
  it('maps status, message and carries the errorKey as the machine-readable key', () => {
    const httpError = fromOpenpeepsError(
      allPeepError({ code: 401, errorKey: 'authNeeded' }),
    ) as unknown as HttpError;
    expect(httpError.status).toBe(401);
    expect(httpError.message).toBe('authNeeded');
    expect(httpError.key).toBe('authNeeded');
  });

  it('keeps a human-readable message when the OpenpeepsError carries one', () => {
    const httpError = fromOpenpeepsError(
      allPeepError({
        code: 403,
        errorKey: 'error.jamRsvpRequired',
        message: 'You need to RSVP to join this jam',
      }),
    ) as unknown as HttpError;
    expect(httpError.status).toBe(403);
    expect(httpError.message).toBe('You need to RSVP to join this jam');
    expect(httpError.key).toBe('error.jamRsvpRequired');
  });

  it('defaults to 500 when no code is set', () => {
    const httpError = fromOpenpeepsError(
      allPeepError({ errorKey: 'internalError' }),
    ) as unknown as HttpError;
    expect(httpError.status).toBe(500);
    expect(httpError.key).toBe('internalError');
  });

  it('rethrowIfOpenpeepsError re-emits the transformed HTTP error', () => {
    const thrown = (() => {
      try {
        rethrowIfOpenpeepsError(
          allPeepError({ code: 401, errorKey: 'error.jamGuestPassRequired' }),
        );
        return undefined;
      } catch (e) {
        return e;
      }
    })() as unknown as HttpError;
    expect(thrown).toBeDefined();
    expect(thrown.status).toBe(401);
    expect(thrown.key).toBe('error.jamGuestPassRequired');
    expect(thrown.message).toBe('error.jamGuestPassRequired');
  });

  it('rethrowIfOpenpeepsError passes non-Openpeeps errors through untouched', () => {
    const boom = new Error('boom');
    const thrown = (() => {
      try {
        rethrowIfOpenpeepsError(boom);
        return undefined;
      } catch (e) {
        return e;
      }
    })();
    expect(thrown).toBe(boom);
  });

  it('preserves `parameters` (the old bug dropped them)', () => {
    const httpError = fromOpenpeepsError(
      allPeepError({
        code: 404,
        errorKey: 'error.jamNotFound',
        parameters: { jamId: 'abc' },
      }) as unknown as OpenpeepsError,
    ) as unknown as HttpError;
    expect(httpError.parameters).toEqual({ jamId: 'abc' });
    expect(httpError.errorKey).toBe('error.jamNotFound');
    expect(httpError.status).toBe(404);
  });

  it('marks the error as an HTTP error so Riddl serializes it, not 500', () => {
    const httpError = fromOpenpeepsError(
      allPeepError({ code: 403, errorKey: 'forbidden' }),
    ) as unknown as HttpError;
    expect(httpError.__HTTP_ERROR__).toBe(true);
  });
});

describe('factory options argument (Phase 3, decision D2)', () => {
  it('badRequest carries errorKey + parameters when provided', () => {
    const e = badRequest('Bad request', {
      errorKey: 'error.validation',
      parameters: { field: 'name' },
    }) as unknown as HttpError;
    expect(e.status).toBe(400);
    expect(e.errorKey).toBe('error.validation');
    expect(e.parameters).toEqual({ field: 'name' });
  });

  it('forbidden carries errorKey when provided, and omits it otherwise', () => {
    const withKey = forbidden('Forbidden', {
      errorKey: 'error.forbidden',
    }) as unknown as HttpError;
    expect(withKey.errorKey).toBe('error.forbidden');

    const withoutKey = forbidden('Forbidden') as unknown as HttpError;
    expect(withoutKey.errorKey).toBeUndefined();
    expect(withoutKey.key).toBeUndefined();
  });

  it('keeps the legacy `authNeeded(message, key)` signature working', () => {
    const legacy = authNeeded(
      'A guest pass is required to join this jam',
      'error.jamGuestPassRequired',
    ) as unknown as HttpError;
    expect(legacy.status).toBe(401);
    expect(legacy.message).toBe('A guest pass is required to join this jam');
    expect(legacy.key).toBe('error.jamGuestPassRequired');
    // The legacy dot-key is surfaced as `errorKey` too, so the client's
    // `errorKey ?? key` chain resolves it.
    expect(legacy.errorKey).toBe('error.jamGuestPassRequired');
  });

  it('authNeeded accepts the new `{ errorKey }` object form', () => {
    const modern = authNeeded('Authentication needed', {
      errorKey: 'authNeeded',
    }) as unknown as HttpError;
    expect(modern.status).toBe(401);
    expect(modern.errorKey).toBe('authNeeded');
  });
});

describe('errorSpec', () => {
  it('exposes a stable message for the OpenAPI spec', () => {
    expect(errorSpec('Forbidden')).toEqual({ message: 'Forbidden' });
  });
});
