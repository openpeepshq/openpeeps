import type { OpenpeepsError } from '@openpeepshq/common/types';
import { isOpenpeepsError } from '@openpeepshq/core/errors';
import { isOAuthError } from '@openpeepshq/core/oauth';

/**
 * Optional machine-readable fields for the HTTP error factories below.
 * Convention B (string factories) accepts these as an opt-in second
 * argument (Phase 3, decision D2: zero breaking change to existing call
 * sites; Phase 4 adds `errorKey` to the remaining raw-English sites).
 */
export interface HttpErrorOptions {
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
 *
 * The wire body of a thrown error is Riddl's `JSON.stringify` of this
 * object, so everything set here is enumerable and reaches the client. The
 * edge normalizer (`#lib/errorEdge`) rewrites that body to the shared
 * contract (`apiErrorResponseBodySchema`): `success:false`, a
 * human-readable `message`, and `errorKey` (plus the legacy `key` during
 * the transition). `parameters` travels with the object so the single
 * `OpenpeepsError` conversion point (`#lib/endpoint`) keeps it intact — it
 * is not part of the wire contract itself.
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
  // A bare English message (no dot) keeps its old shape. New callers pass
  // `{ errorKey, parameters }`.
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
  targetOrOptions?: string | HttpErrorOptions,
  options?: HttpErrorOptions,
) => {
  let target: string | undefined;
  let opts: HttpErrorOptions | undefined;
  if (typeof targetOrOptions === 'string') {
    target = targetOrOptions;
    opts = options;
  } else {
    opts = targetOrOptions;
  }
  return httpError(
    404,
    target ? `${target} not found` : 'Not found',
    undefined,
    opts,
  );
};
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
/**
 * Map a core `OpenpeepsError` onto a Riddl-compatible HTTP error.
 *
 * Carries `errorKey` (so the client's `errorKey` resolution works) and
 * `parameters` (preserved — Phase 3 fixes the old bug that dropped them).
 * The visible `message` is the human-readable text when the
 * `OpenpeepsError` carries one, otherwise the `errorKey` — the client
 * resolves the `errorKey` via `t()`, so callers that throw bare
 * `{ errorKey }` (the dominant core convention) still get translatable copy.
 *
 * The HTTP status comes from the error's `code` (defaulting to 500), so an
 * `OpenpeepsError` converted here reaches the wire with its intended status,
 * `errorKey`, and `parameters` intact.
 */
export const fromOpenpeepsError = (allPeepError: OpenpeepsError) =>
  httpError(
    allPeepError.code ?? 500,
    (allPeepError as { message?: string }).message ?? allPeepError.errorKey,
    allPeepError.errorKey,
    {
      errorKey: allPeepError.errorKey,
      parameters: allPeepError.parameters,
    },
  );

/**
 * OpenAPI documentation entry for a documented error response (used by the
 * per-route `Error` exports). Riddl reads only `.message` for the spec, but
 * this keeps a single stable, typed shape for the documented error contract
 * instead of the live (throwable) factories.
 */
export const errorSpec = (message: string) => ({
  message,
});
export type ErrorSpec = ReturnType<typeof errorSpec>;

export const rethrowIfOAuthError = (err: unknown): never => {
  if (isOAuthError(err)) {
    throw badRequest(err.message);
  }
  throw err;
};

/**
 * @deprecated The handler wrapper in `#lib/endpoint` converts
 * `OpenpeepsError`s at the single conversion point, so routes no longer need
 * per-call-site rethrow wiring. Kept temporarily for readability/back-compat;
 * removed in a later pass once the edge is proven (Phase 3, decision D4).
 */
export const rethrowIfOpenpeepsError = (err: unknown): never => {
  if (isOpenpeepsError(err)) {
    throw fromOpenpeepsError(err as OpenpeepsError);
  }
  throw err;
};
