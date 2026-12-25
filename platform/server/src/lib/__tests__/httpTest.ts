import type { Express } from 'express';

export type HttpResponse = {
  status: number;
  contentType: string;
  text: string;
  headers: Headers;
  json: () => Record<string, unknown>;
};

/**
 * Serves `app` on an ephemeral port, runs one request, and always closes the
 * server in `finally`. Keeps the socket lifetime deterministic even when the
 * route handler throws, so a `listen(0)` leak can't hang the suite.
 *
 * The three atproto route suites (well-known, xrpc, install) previously each
 * carried a copy of this helper with slightly different return shapes; the
 * richest one is shared here. `init` maps onto `RequestInit` (e.g. to set a
 * `host` header for `.well-known/atproto-did` resolution).
 */
export const fetchOn = async (
  app: Express,
  path: string,
  init: RequestInit = {},
): Promise<HttpResponse> => {
  const server = app.listen(0);
  const address = server.address();
  if (!address || typeof address === 'string') {
    server.close();
    throw new Error('no port');
  }
  try {
    const response = await fetch(
      `http://127.0.0.1:${address.port}${path}`,
      init,
    );
    const text = await response.text();
    return {
      status: response.status,
      contentType: response.headers.get('content-type') ?? '',
      text,
      headers: response.headers,
      json: () => JSON.parse(text) as Record<string, unknown>,
    };
  } finally {
    server.close();
  }
};
