import { endpoint, z } from '#lib/endpoint';
import { notFound } from '#lib/errors';
import { logout } from '#lib/handlers/sso/oidc';

export const Param = z.object({ id: z.string() });

export const Error = {
  404: notFound(),
};

// Riddl validates the response body against `Output` (defaulting to
// z.object({}), which would strip every field), so the result shape must be
// declared here explicitly.
export const Output = z.object({
  ok: z.boolean(),
  revoked: z.boolean(),
  error: z.string().optional(),
});

// Logout callback (RP-initiated front-channel logout). The client calls this
// with its local access token (Authorization header) just before it is sent to
// the provider's end_session_endpoint, so the local session is revoked first.
// Same-origin SPA traffic carries the token in the header; a `token` query
// param is accepted as a fallback for token-less redirects.
export const apiEndpoint = endpoint({ Param, Output, Error }).handle(
  async (input: { id: string }, event) => {
    const headerToken = event.request.headers
      .get('authorization')
      ?.replace(/^Bearer\s+/i, '');
    const token =
      headerToken || event.url.searchParams.get('token') || undefined;
    const result = await logout(input.id, token);
    if (!result.ok) {
      throw notFound('OIDC provider');
    }
    return result;
  },
);
