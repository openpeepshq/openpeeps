import { endpoint } from '#lib/endpoint';
import { adminSubscriberSchema } from '@openpeepshq/common/types';
import type { RequestEvent } from '@riddl/core';
import { forbidden } from '#lib/errors';
import { ensureRoleCapabilities } from '#lib/auth';
import {
  listSubscribers,
  stripeMembershipActive,
} from '@openpeepshq/core/stripe';

export const Output = adminSubscriberSchema.array();

export const Error = {
  403: forbidden(),
};

export const apiEndpoint = endpoint({ Output, Error }).handle(
  async (_, event: RequestEvent) => {
    await ensureRoleCapabilities(event, ['core-billing-read']);
    if (!(await stripeMembershipActive())) return [];
    return listSubscribers();
  },
);
