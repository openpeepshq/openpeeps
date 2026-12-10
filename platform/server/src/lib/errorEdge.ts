/**
 * Edge normalizer for the server's error wire contract (Phase 3 of the
 * error-standardization effort, issue #86/#1917 — decision D1-A).
 *
 * This runs at the single choke point every API error leaves the server:
 * it wraps the Riddl API handler (in `server.ts`) and rewrites any non-OK
 * JSON response body to the shared contract so that *every* error path —
 * Riddl validation 400, a thrown `__HTTP_ERROR__`, the generic 500, an
 * `OpenpeepsError` converted at the edge, and the plugin 404 — conforms,
 * with no edits to the individual route files.
 *
 * The contract (`apiErrorResponseBodySchema` in `@openpeepshq/common/types`):
 *
 *   { success: false, message: <string>, errorKey?: <string> }
 *
 * During the transition to the not-yet-complete Phase 2 client migration we
 * additionally keep two fields the existing clients still read:
 *   - `status` — `apiErrorMessage`'s `errorStatus` reads it for the localized
 *     401/403/404/5xx copy, so dropping it would regress non-i18n-key errors
 *     to their raw English message;
 *   - `key`   — old clients resolve `errorKey ?? key`; `errorKey` is emitted
 *     alongside it.
 * Both are dropped in Phase 4 once the old clients are confirmed gone. We do
 * NOT emit `__HTTP_ERROR__`, `parameters`, or the structured validation dump
 * (nothing consumes them; keeping them off the wire is simpler and safer).
 */

/** Riddl's validation-failure prefixes (see `@riddl/core/dist/validation.js`). */
const VALIDATION_MESSAGE_PREFIXES = [
  'Invalid body.',
  'Invalid query.',
  'Invalid param.',
  'Invalid JSON body',
] as const;

const isValidationErrorMessage = (message: string): boolean =>
  VALIDATION_MESSAGE_PREFIXES.some((prefix) => message.startsWith(prefix));

/** A status-appropriate human fallback when the body has no usable message. */
const genericMessage = (status: number): string => {
  if (status === 400) return 'Invalid request';
  if (status === 401) return 'Authentication needed';
  if (status === 403) return 'Forbidden';
  if (status === 404) return 'Not found';
  if (status >= 500) return 'Internal server error';
  return 'Request failed';
};

interface ParsedErrorBody {
  success?: unknown;
  message?: unknown;
  errorKey?: unknown;
  key?: unknown;
  status?: unknown;
}

const stringOr = (value: unknown): string | undefined =>
  typeof value === 'string' && value.length > 0 ? value : undefined;

/**
 * Normalize a single non-OK JSON error response to the wire contract.
 *
 * Returns the original `response` unchanged when it is not an error JSON
 * body (2xx, non-JSON, or streaming/SSE bodies), so success payloads and
 * event streams pass through untouched.
 */
export const normalizeErrorEdge = async (
  response: Response,
): Promise<Response> => {
  // Only non-OK responses are error bodies.
  if (response.status < 400) return response;

  const contentType = response.headers.get('content-type') ?? '';
  if (!contentType.includes('application/json')) return response;

  const status = response.status;
  let parsed: ParsedErrorBody = {};
  try {
    parsed = (await response.json()) as ParsedErrorBody;
  } catch {
    // A JSON-tagged body that fails to parse — fall back to a generic message.
    parsed = {};
  }

  const rawMessage = stringOr(parsed.message);
  const isValidationDump =
    rawMessage !== undefined && isValidationErrorMessage(rawMessage);

  // The machine key is `errorKey` (new) with a `key` (legacy) fallback;
  // emit both so old and new clients resolve it identically. Riddl
  // validation 400s carry no key of their own, so map them to
  // `error.validation` (Phase 3, decision D6) so the generic copy is
  // translatable.
  const errorKey =
    stringOr(parsed.errorKey) ??
    stringOr(parsed.key) ??
    (status === 400 && isValidationDump ? 'error.validation' : undefined);

  const message =
    errorKey !== undefined && errorKey !== 'error.validation'
      ? errorKey
      : rawMessage !== undefined && !isValidationDump
        ? rawMessage
        : genericMessage(status);

  const body: Record<string, unknown> = {
    success: false,
    status,
    message,
  };
  if (errorKey !== undefined) {
    body.errorKey = errorKey;
    body.key = errorKey;
  }

  const serialized = JSON.stringify(body);
  return new Response(serialized, {
    status,
    headers: { 'content-type': 'application/json' },
  });
};
