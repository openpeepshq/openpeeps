import { endpoint } from '#lib/endpoint';
import type { RequestEvent } from '@riddl/core';
import {
  oauthClientCreatedSchema,
  oauthClientCreationSchema,
  type OAuthClientCreation,
} from '@openpeepshq/common/types';
import { createOAuthClient } from '@openpeepshq/core/oauth';
import { auditAction } from '#lib/audit';
import { ensureRoleCapabilities } from '#lib/auth';
import { badRequest, forbidden, rethrowIfOAuthError } from '#lib/errors';

export const Input = oauthClientCreationSchema;
export const Output = oauthClientCreatedSchema;

export const Error = {
  400: badRequest(),
  403: forbidden(),
};

export const apiEndpoint = endpoint({ Input, Output, Error }).handle(
  async (input: OAuthClientCreation, event: RequestEvent) => {
    await ensureRoleCapabilities(event, ['core-config-update']);
    const client = await createOAuthClient(input).catch(rethrowIfOAuthError);

    if (event.context.currentProfile) {
      void auditAction(event, event.context.currentProfile, {
        action: 'oauthClient.create',
        targetType: 'oauthClient',
        targetId: client.id,
        targetLabel: client.name,
        metadata: { confidential: client.confidential },
      });
    }

    return client;
  },
);
