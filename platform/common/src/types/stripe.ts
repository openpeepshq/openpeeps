import { z } from 'zod';
import { successFailureResponseSchema, publicProfileSchema } from './api';

export const stripeSubscriptionStatusSchema = z.enum([
  'incomplete',
  'incomplete_expired',
  'trialing',
  'active',
  'past_due',
  'canceled',
  'unpaid',
  'paused',
]);

const paymentMethodSchema = z
  .object({
    brand: z.string().nullable(),
    last4: z.string().nullable(),
  })
  .nullable();

export const stripeSubscriptionDataSchema = z.discriminatedUnion('status', [
  z.object({
    subscriptionId: z.string().nullable(),
    status: stripeSubscriptionStatusSchema,
    priceId: z.string().nullable(),
    currentPeriodStart: z.number().nullable(),
    currentPeriodEnd: z.number().nullable(),
    cancelAtPeriodEnd: z.boolean(),
    paymentMethod: paymentMethodSchema,
  }),
  z.object({
    status: z.literal('none'),
  }),
]);

export const stripeCustomerPortalResponseSchema =
  successFailureResponseSchema.extend({
    url: z.string().optional(),
  });

export type StripeSubscriptionData = z.infer<
  typeof stripeSubscriptionDataSchema
>;
export type StripeCustomerPortalResponseSchema = z.infer<
  typeof stripeCustomerPortalResponseSchema
>;

/**
 * A paid-member profile joined to its Stripe customer and subscription state.
 * Returned by the admin `GET /admin/subscriptions` endpoint. Only the
 * profile's public fields and the last4/brand of the payment method are
 * surfaced — never raw Stripe customer PII.
 */
export const adminSubscriberSchema = z.object({
  profile: publicProfileSchema,
  stripeCustomerId: z.string(),
  subscription: stripeSubscriptionDataSchema,
});
export type AdminSubscriber = z.infer<typeof adminSubscriberSchema>;

/** Result of an admin refund of a subscriber's most recent paid invoice. */
export const adminRefundResultSchema = z.object({
  success: z.literal(true),
  refunded: z.boolean(),
  amount: z.number().optional(),
  currency: z.string().optional(),
  invoiceId: z.string().optional(),
});
export type AdminRefundResult = z.infer<typeof adminRefundResultSchema>;
