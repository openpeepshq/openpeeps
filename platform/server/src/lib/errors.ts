import type { OpenpeepsError } from '@openpeepshq/common/types';
import { isOpenpeepsError } from '@openpeepshq/core/errors';
import { isOAuthError } from '@openpeepshq/core/oauth';

/**
 * Optional machine-readable fields for the HTTP error factories below.
 * Convention B (string factories) accepts these as an opt-in second
 * argument (Phase 3, decision D2: zero breaking change to existing call
 * sites; Phase 4 adds `errorKey` to the remaining raw-English sites).
 */
interface HttpErrorOptions {
  /** i18n key the client resolves with `t()`; emitted on the wire as `errorKey`. */
  errorKey?: string;
  /**
   * Template values for the `errorKey` copy. Travels with the object so the
   * `OpenpeepsError` conversion point (`#lib/endpoint`) keeps it intact; it
   * is not part of the wire contract — the edge normalizer drops it.
   */
  parameters?: Record<string, unknown>;
}

/**
 * HTTP error helpers — produces error objects compatible with Riddl's
 * response handler. Riddl's `api()` catches throwables marked with
 * `__HTTP_ERROR__: true` and translates them to JSON responses with the
 * given status code (see `riddl/core/src/api.ts` and
 * `riddl/core/src/errors.ts`).
 *
 * The shape matches Riddl's own `error(...)` factory but is inlined here so
 * we don't depend on a subpath that isn't exposed by `@riddl/core`'s
 * `package.json#exports`.
 */
const httpError = (
  status: number,
  message: string,
  key?: string,
  options?: HttpErrorOptions,
) => {
  const e = new Error() as Error & {
    __HTTP_ERROR__: true;
    status: number;
    key?: string;
    errorKey?: string;
    parameters?: Record<string, unknown>;
  };
  e.__HTTP_ERROR__ = true;
  e.status = status;
  Object.defineProperty(e, 'message', {
    value: message,
    enumerable: true,
    writable: true,
    configurable: true,
  });
  if (key !== undefined) e.key = key;
  const errorKey = options?.errorKey ?? key;
  if (errorKey !== undefined) e.errorKey = errorKey;
  if (options?.parameters) e.parameters = options.parameters;
  return e;
};

export const badRequest = (
  message = 'Bad request',
  options?: HttpErrorOptions,
) => httpError(400, message, undefined, options);
const isDotKey = (value: string): boolean =>
  /^[a-z][a-zA-Z0-9]*(\.[a-zA-Z][a-zA-Z0-9]*)+$/.test(value);

export const authNeeded = (
  message = 'Authentication needed',
  options?: HttpErrorOptions | string,
) => {
  // Legacy string forms (the only factory whose 2nd positional arg was a
  // string `key`):
  //   authNeeded('error.jamGuestPassRequired')          — a single i18n dot-key,
  //   authNeeded('A guest pass is required', 'error.jamGuestPassRequired') —
  //   a human-readable message plus the dot-key.
  // A bare English message (no dot) keeps its old shape. Now callers pass
  // `{{ errorKey, parameters }`.
  if (typeof options === 'string') {
    return httpError(401, message, isDotKey(message) ? message : options);
  }
  if (isDotKey(message)) {
    return httpError(401, message, message);
  }
  return httpError(401, message, undefined, options);
};
export const forbidden = (message = 'Forbidden', options?: HttpErrorOptions) =>
  httpError(403, message, undefined, options);
export const notFound = (
  target?: string,
  options?: HttpErrorOptions,
) => httpError(404, target ? `${target} not found` : 'Not found', undefined, options);
export const conflict = (message = 'Conflict', options?: HttpErrorOptions) =>
  httpError(409, message, undefined, options);
export const payloadTooLarge = (
  message = 'Payload too large',
  options?: HttpErrorOptions,
) => httpError(413, message, undefined, options);
export const unprocessableRequest = (
  message = 'Invalid request',
  options?: HttpErrorOptions,
) => httpError(422, message, undefined, options);
export const internalError = (
  message = 'Internal error',
  options?: HttpErrorOptions,
) => httpError(500, message, undefined, options);
export const fromOpenpeepsError = (allPeepError: OpenpeepsError) =>
  httpError(
    allPeepError.code || 500,
    (allPeepError as { message?: string }).message ?? allPeepError.errorKey,
    allPeepError.errorKey,
    {
      errorKey: allPeepError.errorKey,
      parameters: allPeepError.parameters,
    },
  );

export const rethrowIfOAuthError = (err: unknown): never => {
  if (isOAuthError(err)) {
    throw badRequest(err.message);
  }
  throw err;
};

export const rethrowIfOpenpeepsError = (err: unknown): never => {
  if (isOpenpeepsError(err)) {
    throw fromOpenpeepsError(err as OpenpeepsError);
  }
  throw err;
};
