import type { Response } from 'express';

export const xrpcError = (
  res: Response,
  status: number,
  error: string,
  message: string,
) => res.status(status).json({ error, message });

/**
 * 400 InvalidRequest — a request the client shaped wrong. In the DPoP guards
 * this covers the missing-`DPoP`-header cases:
 *
 * - `requireAtprotoSession`: a bound token (`cnf.jkt`) presented with the
 *   `DPoP` scheme but no `DPoP` header;
 * - `requireDpopOnToken` (`/oauth/token`): no `DPoP` header at all.
 *
 * An *unusable* proof (malformed, stale `iat`, replayed `jti`, `ath`/`jkt`
 * mismatch — anything making `verifyDpop` return undefined) is answered
 * **401** "DPoP proof required" by {@link authRequired} by BOTH guards, not
 * here (pinned by the mismatched-`ath` wire test and the token-endpoint
 * 401 tests in auth.test.ts / oauth.test.ts).
 *
 * The deliberate counterpart to {@link authRequired}: the 401-vs-400 split is
 * load-bearing — do not flatten it.
 */
export const invalidRequest = (res: Response, message: string) =>
  xrpcError(res, 400, 'InvalidRequest', message);

/**
 * 401 AuthenticationRequired — the caller's credentials or scheme are not
 * usable. In the DPoP guards this covers:
 *
 * - no usable `Authorization` header (wrong/absent scheme) or an invalid AT
 *   Protocol session (`requireAtprotoSession`);
 * - a DPoP-bound token (`cnf.jkt`) presented with the plain `Bearer` scheme
 *   instead of `DPoP` (`requireAtprotoSession`);
 * - a bound token presented with the `DPoP` scheme whose proof is
 *   **unusable** (malformed, stale `iat`, replayed `jti`, `ath`/`jkt`
 *   mismatch — anything making `verifyDpop` return undefined), answered
 *   "DPoP proof required" (`requireAtprotoSession`); this is the case the
 *   mismatched-`ath` wire test pins;
 * - a PRESENT DPoP proof on `/oauth/token` that fails validation
 *   (`requireDpopOnToken`) — only the *missing* header on that endpoint is a
 *   400 via {@link invalidRequest}.
 *
 * The deliberate counterpart to {@link invalidRequest}: 401 = "wrong/absent
 * scheme" *or* "authentication material (a presented proof) that does not
 * validate"; 400 = "the `DPoP` header itself is missing". See the guard
 * docstrings in `auth.ts`.
 */
export const authRequired = (
  res: Response,
  message = 'Authentication required',
) => xrpcError(res, 401, 'AuthenticationRequired', message);

export const notFound = (res: Response, message = 'Not found') =>
  xrpcError(res, 404, 'NotFound', message);

export const methodNotImplemented = (res: Response, nsid: string) =>
  xrpcError(res, 501, 'MethodNotImplemented', nsid);
