import type Stripe from 'stripe';
import { sql } from 'drizzle-orm';
import { getStripe } from './connection';
import { stripeCache } from './cache';
import { allpeepDb } from '../db';
import { profileSettings } from '../db/pg/schema/documents';
import { findProfile } from '../profiles';
import type { StripeSubscriptionData } from '@openpeepshq/common/types';
import {
  publicProfileSchema,
  stripeSubscriptionDataSchema,
} from '@openpeepshq/common/types';

/**
 * Profiles that have a Stripe customer id on record. Returns the profile id
 * and the Stripe customer id so the admin can join the two without leaking
 * raw profile data.
 */
export const listStripeCustomerProfileIds = async (): Promise<
  { profileId: string; customerId: string }[]
> => {
  const { db } = await allpeepDb();
  const rows = await db
    .select({
      profileId: profileSettings.profileId,
      body: profileSettings.body,
    })
    .from(profileSettings)
    .where(sql`"body" -> 'stripeSettings' ->> 'customerId' is not null`);

  return rows.flatMap((row) => {
    const customerId =
      (row.body as { stripeSettings?: { customerId?: unknown } })
        ?.stripeSettings?.customerId ?? null;
    if (typeof customerId !== 'string' || !customerId) return [];
    return [{ profileId: row.profileId, customerId }];
  });
};

const paymentMethodSummary = (
  method: Stripe.Subscription['default_payment_method'] | undefined,
) => {
  if (!method || typeof method === 'string') return null;
  return {
    brand: method.card?.brand ?? null,
    last4: method.card?.last4 ?? null,
  };
};

const toAdminSubscription = (
  subscription: Stripe.Subscription,
): StripeSubscriptionData => {
  return {
    subscriptionId: subscription.id,
    status: subscription.status,
    priceId: subscription.items.data[0]?.price.id ?? null,
    currentPeriodEnd:
      (subscription as { current_period_end?: number }).current_period_end ??
      subscription.ended_at ??
      null,
    currentPeriodStart:
      (subscription as { current_period_start?: number })
        .current_period_start ??
      subscription.start_date ??
      null,
    cancelAtPeriodEnd: subscription.cancel_at_period_end,
    paymentMethod: paymentMethodSummary(subscription.default_payment_method),
  };
};

/**
 * Fetch the latest Stripe subscription for a customer (or none). Unlike the
 * cache-driven helper used for the member's own view, this reads directly so
 * an admin always sees the current state.
 */
const fetchAdminSubscription = async (
  stripe: Stripe,
  customerId: string,
): Promise<StripeSubscriptionData> => {
  const result = await stripe.subscriptions.list({
    customer: customerId,
    limit: 1,
    status: 'all',
    expand: ['data.default_payment_method'],
  });
  const subscription = result.data[0];
  if (!subscription) return { status: 'none' };
  return stripeSubscriptionDataSchema.parse(toAdminSubscription(subscription));
};

export const listSubscribers = async () => {
  const stripe = await getStripe();
  const entries = await listStripeCustomerProfileIds();

  return Promise.all(
    entries.map(async ({ profileId, customerId }) => {
      const profile = await findProfile(profileId);
      if (!profile) return null;
      const subscription = await fetchAdminSubscription(stripe, customerId);
      return {
        profile: publicProfileSchema.parse(profile),
        stripeCustomerId: customerId,
        subscription,
      };
    }),
  ).then((rows) => rows.filter((r): r is NonNullable<typeof r> => r !== null));
};

/**
 * Resolve the local profile that owns a Stripe customer. Returns the profile
 * (for audit labels) or `undefined` when no profile is linked to the customer
 * or the profile no longer exists.
 */
export const findSubscriberProfileByCustomerId = async (customerId: string) => {
  const entries = await listStripeCustomerProfileIds();
  const match = entries.find((e) => e.customerId === customerId);
  if (!match) return undefined;
  return findProfile(match.profileId);
};

/**
 * Cancel the customer's active subscription at the end of the period.
 * The subscriber keeps access until then; nothing is refunded.
 */
export const cancelSubscriptionAtPeriodEnd = async (
  customerId: string,
): Promise<StripeSubscriptionData> => {
  const stripe = await getStripe();
  const result = await stripe.subscriptions.list({
    customer: customerId,
    limit: 1,
    status: 'active',
    expand: ['data.default_payment_method'],
  });
  const subscription = result.data[0];
  if (!subscription) return { status: 'none' };

  await stripe.subscriptions.update(subscription.id, {
    cancel_at_period_end: true,
  });
  await stripeCache.del(customerId);
  return toAdminSubscription({ ...subscription, cancel_at_period_end: true });
};

/**
 * Cancel the customer's active subscription immediately. The subscriber loses
 * access right away and the current period is not refunded.
 */
export const cancelSubscriptionImmediately = async (
  customerId: string,
): Promise<StripeSubscriptionData> => {
  const stripe = await getStripe();
  const result = await stripe.subscriptions.list({
    customer: customerId,
    limit: 1,
    status: 'active',
    expand: ['data.default_payment_method'],
  });
  const subscription = result.data[0];
  if (!subscription) return { status: 'none' };

  await stripe.subscriptions.cancel(subscription.id);
  await stripeCache.del(customerId);
  return toAdminSubscription({ ...subscription, status: 'canceled' });
};

export interface RefundLatestInvoiceResult {
  refunded: boolean;
  amount?: number;
  currency?: string;
  invoiceId?: string;
}

/**
 * Refund the most recent paid invoice for the customer. Returns the refunded
 * amount and currency so the caller can surface it and audit the action.
 */
export const refundLatestInvoice = async (
  customerId: string,
): Promise<RefundLatestInvoiceResult> => {
  const stripe = await getStripe();
  const invoices = await stripe.invoices.list({
    customer: customerId,
    status: 'paid',
    limit: 1,
    expand: ['data.payments'],
  });
  const invoice = invoices.data[0];
  if (!invoice) return { refunded: false };

  // Stripe 18 moved the payment pointer from `invoice.payment_intent` to the
  // `payments` list; each entry carries a charge or payment intent.
  const paymentIntent = invoice.payments?.data
    ?.map((payment) => payment.payment)
    .find((payment) => payment.payment_intent);
  const chargeId =
    typeof paymentIntent?.payment_intent === 'string'
      ? paymentIntent.payment_intent
      : (paymentIntent?.payment_intent?.id ?? null);
  if (!chargeId) return { refunded: false };

  const refund = await stripe.refunds.create({
    charge: chargeId,
    reason: 'requested_by_customer',
  });
  return {
    refunded: true,
    amount: refund.amount,
    currency: refund.currency,
    invoiceId: invoice.id,
  };
};
