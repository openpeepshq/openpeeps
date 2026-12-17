import { endpoint, z } from '#lib/endpoint';
import { adminRefundResultSchema } from '@openpeepshq/common/types';
import type { RequestEvent } from '@riddl/core';
import { forbidden, notFound, unprocessableRequest } from '#lib/errors';
import { ensureRoleCapabilities } from '#lib/auth';
import { auditAction } from '#lib/audit';
import {
  findSubscriberProfileByCustomerId,
  refundLatestInvoice,
  stripeMembershipActive,
} from '@openpeepshq/core/stripe';

export const Param = z.object({
  customerId: z.string(),
});

export const Output = adminRefundResultSchema;

export const Error = {
  403: forbidden(),
  404: notFound(),
  422: unprocessableRequest(),
};

export const apiEndpoint = endpoint({ Param, Output, Error }).handle(
  async (param, event: RequestEvent) => {
    await ensureRoleCapabilities(event, ['core-billing-update']);
    if (!(await stripeMembershipActive())) {
      throw unprocessableRequest(
        'Paid membership is not active on this instance',
      );
    }

    const profile = await findSubscriberProfileByCustomerId(param.customerId);
    if (!profile) {
      throw notFound('Subscriber');
    }

    const result = await refundLatestInvoice(param.customerId);
    if (!result.refunded) {
      throw unprocessableRequest('No paid invoice to refund');
    }

    if (event.context.currentProfile) {
      void auditAction(event, event.context.currentProfile, {
        action: 'subscription.refund',
        targetType: 'profile',
        targetId: profile.id,
        targetLabel: profile.handle,
        metadata: {
          stripeCustomerId: param.customerId,
          invoiceId: result.invoiceId,
          amount: result.amount,
          currency: result.currency,
        },
      });
    }

    return {
      success: true,
      refunded: true,
      amount: result.amount,
      currency: result.currency,
      invoiceId: result.invoiceId,
    };
  },
);
