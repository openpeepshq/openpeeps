import { endpoint, z } from '#lib/endpoint';
import { badRequest, notFound } from '#lib/errors';
import { backchannelLogout } from '#lib/handlers/sso/oidc';

export const Param = z.object({ id: z.string() });

export const Input = z.object({ logout_token: z.string() });

export const Error = {
  400: badRequest(),
  404: notFound(),
};

// Called by the identity provider, not by a member: the signed logout token is
// the only authentication.
export const apiEndpoint = endpoint({ Param, Input, Error }).handle(
  async ({ id, logout_token }) => {
    const result = await backchannelLogout(id, logout_token);
    if (result === 'unknown-provider') throw notFound('OIDC provider');
    if (result === 'invalid-token') throw badRequest('Invalid logout token');
    return {};
  },
);
