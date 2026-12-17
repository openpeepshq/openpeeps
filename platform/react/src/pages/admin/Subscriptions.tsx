import { useMemo, useState } from 'react';
import { CreditCard, Search, XCircle, AlertCircle } from 'lucide-react';
import { matchesQuery } from '@openpeepshq/common/lib';
import type { AdminSubscriber } from '@openpeepshq/common';
import {
  useT,
  useI18n,
  useOpenpeeps,
  useSetPageHeader,
  useServerInfo,
} from '../../index';
import { Avatar } from '../../components';
import { formatDate } from '../../lib/datetime';
import {
  Button,
  Input,
  LoadingSpinner,
  Dialog,
  DialogActions,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@openpeepshq/react-ui';

type SortState = {
  column: 'handle' | 'status' | 'periodEnd';
  direction: 'asc' | 'desc';
};

type SubscriptionData = AdminSubscriber['subscription'];

const subscriptionPeriodEnd = (sub: SubscriptionData): number | null =>
  sub.status === 'none' ? null : sub.currentPeriodEnd;

const subscriptionPaymentMethod = (sub: SubscriptionData) =>
  sub.status === 'none' ? null : sub.paymentMethod;

const subscriptionCancelAtPeriodEnd = (sub: SubscriptionData): boolean =>
  sub.status !== 'none' && sub.cancelAtPeriodEnd;

export function AdminSubscriptions() {
  const t = useT();
  const { i18n } = useI18n();
  const { openpeepsApi } = useOpenpeeps();
  const serverInfo = useServerInfo();
  const profilesQuery = openpeepsApi.admin.useSubscribersList();
  const cancelSubscriptionAction =
    openpeepsApi.admin.cancelSubscriptionAction();
  const cancelSubscriptionNowAction =
    openpeepsApi.admin.cancelSubscriptionNowAction();
  const refundSubscriptionAction =
    openpeepsApi.admin.refundSubscriptionAction();

  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<SortState>({
    column: 'periodEnd',
    direction: 'asc',
  });
  const [cancelTarget, setCancelTarget] = useState<AdminSubscriber | null>(
    null,
  );
  const [cancelMode, setCancelMode] = useState<
    'periodEnd' | 'immediate' | null
  >(null);
  const [refundTarget, setRefundTarget] = useState<AdminSubscriber | null>(
    null,
  );
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const stripeMembershipEnabled =
    !!serverInfo.payments?.stripe?.paidMembership?.enabled;

  useSetPageHeader(
    t('admin.subscriptions.title', { defaultValue: 'Subscriptions' }),
    <CreditCard size={20} className="text-muted-foreground" />,
  );

  const sorted = useMemo(() => {
    const subscribers = profilesQuery.data ?? [];
    const searched = search
      ? subscribers.filter((s) => matchesQuery(s.profile, search))
      : subscribers;
    const multiplier = sort.direction === 'asc' ? 1 : -1;
    return [...searched].sort((a, b) => {
      const getValue = (item: AdminSubscriber) => {
        switch (sort.column) {
          case 'handle':
            return (item.profile.handle ?? '').toLowerCase();
          case 'status':
            return item.subscription.status;
          case 'periodEnd':
            return (
              subscriptionPeriodEnd(item.subscription) ??
              (item.subscription.status === 'none'
                ? 0
                : item.subscription.currentPeriodStart) ??
              0
            );
          default:
            return 0;
        }
      };
      const aVal = getValue(a);
      const bVal = getValue(b);
      if (aVal < bVal) return -multiplier;
      if (aVal > bVal) return multiplier;
      return 0;
    });
  }, [profilesQuery.data, search, sort]);

  const openCancel = (
    subscriber: AdminSubscriber,
    mode: 'periodEnd' | 'immediate',
  ) => {
    setCancelTarget(subscriber);
    setCancelMode(mode);
  };

  return (
    <div className="p-4">
      {!stripeMembershipEnabled ? (
        <div className="rounded-md border border-destructive/40 bg-destructive/10 p-4 text-sm">
          <p className="text-destructive">
            {t('admin.subscriptions.disabled', {
              defaultValue:
                'Paid membership is not active on this instance. Enable it in Configuration → Payments to manage subscriptions.',
            })}
          </p>
        </div>
      ) : (
        <>
          {successMessage ? (
            <div
              role="status"
              className="mb-4 rounded-md border border-success/40 bg-success/10 p-3 text-sm text-success"
            >
              {successMessage}
            </div>
          ) : null}
          <form
            role="search"
            className="mb-4"
            onSubmit={(e) => {
              e.preventDefault();
            }}
          >
            <div className="relative max-w-md">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder={t('admin.subscriptions.searchPlaceholder', {
                  defaultValue: 'Search subscriber by name or handle',
                })}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-10"
              />
            </div>
          </form>

          {profilesQuery.isLoading ? (
            <div className="text-muted-foreground flex h-32 items-center justify-center text-sm">
              <LoadingSpinner />
              <span className="ml-2">
                {t('admin.subscriptions.loading', {
                  defaultValue: 'Loading…',
                })}
              </span>
            </div>
          ) : profilesQuery.isError ? (
            <div
              role="alert"
              className="text-destructive flex h-32 items-center justify-center text-sm"
            >
              <AlertCircle className="mr-2 h-4 w-4" />
              <span>
                {t('admin.subscriptions.loadError', {
                  defaultValue: 'Failed to load the subscriber list.',
                })}
              </span>
            </div>
          ) : sorted.length === 0 ? (
            <div className="flex w-full items-center justify-center p-4">
              <h2 className="text-lg">
                {t('admin.subscriptions.noSubscribers', {
                  defaultValue: 'No subscribers',
                })}
              </h2>
            </div>
          ) : (
            <div className="rounded-md border">
              <table className="w-full text-sm">
                <thead className="bg-surface">
                  <tr>
                    <SortableHeader
                      label={t('admin.subscriptions.profileColumn', {
                        defaultValue: 'Profile',
                      })}
                      activeColumn="handle"
                      sort={sort}
                      onSort={setSort}
                    />
                    <th className="p-2 text-left">
                      {t('admin.subscriptions.handleColumn', {
                        defaultValue: 'Handle',
                      })}
                    </th>
                    <SortableHeader
                      label={t('admin.subscriptions.statusColumn', {
                        defaultValue: 'Status',
                      })}
                      activeColumn="status"
                      sort={sort}
                      onSort={setSort}
                    />
                    <th className="p-2 text-left">
                      {t('admin.subscriptions.paymentMethodColumn', {
                        defaultValue: 'Payment method',
                      })}
                    </th>
                    <SortableHeader
                      label={t('admin.subscriptions.periodEndColumn', {
                        defaultValue: 'Period ends',
                      })}
                      activeColumn="periodEnd"
                      sort={sort}
                      onSort={setSort}
                    />
                    <th className="p-2 text-right">
                      {t('admin.subscriptions.actionsColumn', {
                        defaultValue: 'Actions',
                      })}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {sorted.map((subscriber) => (
                    <tr key={subscriber.profile.id} className="border-t">
                      <td className="p-2">
                        <div className="flex items-center gap-2">
                          <Avatar profile={subscriber.profile} size={2} />
                          <span>
                            {subscriber.profile.displayName ||
                              `@${subscriber.profile.handle}`}
                          </span>
                        </div>
                      </td>
                      <td className="text-muted-foreground p-2">
                        @{subscriber.profile.handle}
                      </td>
                      <td className="p-2">
                        <SubscriptionStatusBadge
                          status={subscriber.subscription.status}
                          cancelAtPeriodEnd={subscriptionCancelAtPeriodEnd(
                            subscriber.subscription,
                          )}
                          t={t}
                        />
                      </td>
                      <td className="text-muted-foreground p-2">
                        <PaymentMethodLabel
                          method={subscriptionPaymentMethod(
                            subscriber.subscription,
                          )}
                          noMethod={t('admin.subscriptions.noPaymentMethod', {
                            defaultValue: 'No payment method on file',
                          })}
                        />
                      </td>
                      <td className="text-muted-foreground p-2">
                        {periodEndLabel(
                          subscriptionPeriodEnd(subscriber.subscription),
                          i18n.language,
                        )}
                      </td>
                      <td className="p-2 text-right">
                        <SubscriptionRowActions
                          subscriber={subscriber}
                          onCancel={openCancel}
                          onRefund={setRefundTarget}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {cancelTarget && cancelMode ? (
        <CancelSubscriptionModal
          subscriber={cancelTarget}
          mode={cancelMode}
          onClose={() => {
            setCancelTarget(null);
            setCancelMode(null);
          }}
          onSubmit={async () => {
            if (cancelMode === 'periodEnd') {
              await cancelSubscriptionAction({
                customerId: cancelTarget.stripeCustomerId,
              });
              setSuccessMessage(
                t('admin.subscriptions.cancelSuccess', {
                  defaultValue:
                    'Subscription will be canceled at the end of the period.',
                }),
              );
            } else {
              await cancelSubscriptionNowAction({
                customerId: cancelTarget.stripeCustomerId,
              });
              setSuccessMessage(
                t('admin.subscriptions.cancelNowSuccess', {
                  defaultValue: 'Subscription canceled.',
                }),
              );
            }
            setCancelTarget(null);
            setCancelMode(null);
          }}
        />
      ) : null}

      {refundTarget ? (
        <RefundSubscriptionModal
          subscriber={refundTarget}
          onClose={() => setRefundTarget(null)}
          onSubmit={async () => {
            await refundSubscriptionAction({
              customerId: refundTarget.stripeCustomerId,
            });
            setSuccessMessage(
              t('admin.subscriptions.refundSuccess', {
                defaultValue:
                  'The latest invoice has been refunded. The refund appears in the audit trail.',
              }),
            );
            setRefundTarget(null);
          }}
        />
      ) : null}
    </div>
  );
}

function SortableHeader({
  label,
  activeColumn,
  sort,
  onSort,
}: {
  label: string;
  activeColumn: SortState['column'];
  sort: SortState;
  onSort: (next: SortState) => void;
}) {
  const active = sort.column === activeColumn;
  return (
    <th
      className="cursor-pointer select-none p-2 text-left hover:text-foreground"
      onClick={() =>
        onSort({
          column: activeColumn,
          direction: active && sort.direction === 'asc' ? 'desc' : 'asc',
        })
      }
    >
      {label}
      {active ? (
        <span className="ml-1 text-xs text-muted-foreground">
          {sort.direction === 'asc' ? '↑' : '↓'}
        </span>
      ) : null}
    </th>
  );
}

function periodEndLabel(periodEnd: number | null, language: string): string {
  if (!periodEnd) return '—';
  return formatDate(new Date(periodEnd * 1000).toISOString(), language);
}

function PaymentMethodLabel({
  method,
  noMethod,
}: {
  method: ReturnType<typeof subscriptionPaymentMethod>;
  noMethod: string;
}) {
  if (!method || (!method.brand && !method.last4)) return <>{noMethod}</>;
  return (
    <>
      {method.brand ? method.brand.toUpperCase() : ''}
      {method.last4 ? ` •••• ${method.last4}` : ''}
    </>
  );
}

function SubscriptionStatusBadge({
  status,
  cancelAtPeriodEnd,
  t,
}: {
  status: AdminSubscriber['subscription']['status'];
  cancelAtPeriodEnd: boolean;
  t: ReturnType<typeof useT>;
}) {
  const label =
    status === 'active' && cancelAtPeriodEnd
      ? t('admin.subscriptions.status.cancelAtPeriodEnd', {
          defaultValue: 'Cancels at period end',
        })
      : t(`admin.subscriptions.status.${status}`, {
          defaultValue: status,
        });

  const toneClasses =
    status === 'active' && !cancelAtPeriodEnd
      ? 'border-success/30 bg-success/10 text-success'
      : status === 'canceled' || (status === 'active' && cancelAtPeriodEnd)
        ? 'border-destructive/30 bg-destructive/10 text-destructive'
        : status === 'past_due'
          ? 'border-warning/30 bg-warning/10 text-warning'
          : 'border-muted bg-muted/50 text-muted-foreground';

  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${toneClasses}`}
    >
      {status === 'canceled' || (status === 'active' && cancelAtPeriodEnd) ? (
        <XCircle className="mr-1 h-3 w-3" />
      ) : status === 'past_due' ? (
        <AlertCircle className="mr-1 h-3 w-3" />
      ) : null}
      {label}
    </span>
  );
}

function SubscriptionRowActions({
  subscriber,
  onCancel,
  onRefund,
}: {
  subscriber: AdminSubscriber;
  onCancel: (s: AdminSubscriber, mode: 'periodEnd' | 'immediate') => void;
  onRefund: (s: AdminSubscriber) => void;
}) {
  const t = useT();
  const hasActiveSubscription =
    subscriber.subscription.status === 'active' ||
    subscriber.subscription.status === 'past_due';

  if (!hasActiveSubscription) {
    return <span className="text-muted-foreground text-xs">—</span>;
  }

  return (
    <div className="flex items-center justify-end gap-1">
      <Button
        variant="outline"
        size="sm"
        onClick={() => onCancel(subscriber, 'periodEnd')}
        className="text-warning hover:bg-warning/10"
      >
        {t('admin.subscriptions.cancelAtPeriodEnd', {
          defaultValue: 'Cancel at period end',
        })}
      </Button>
      <Button
        variant="outline"
        size="sm"
        onClick={() => onCancel(subscriber, 'immediate')}
        className="text-destructive hover:bg-destructive/10"
      >
        {t('admin.subscriptions.cancelNow', {
          defaultValue: 'Cancel immediately',
        })}
      </Button>
      <Button variant="outline" size="sm" onClick={() => onRefund(subscriber)}>
        {t('admin.subscriptions.refund', {
          defaultValue: 'Refund latest invoice',
        })}
      </Button>
    </div>
  );
}

function CancelSubscriptionModal({
  subscriber,
  mode,
  onClose,
  onSubmit,
}: {
  subscriber: AdminSubscriber;
  mode: 'periodEnd' | 'immediate';
  onClose: () => void;
  onSubmit: () => Promise<void>;
}) {
  const t = useT();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isPeriodEnd = mode === 'periodEnd';

  const handleSubmit = async () => {
    setError(null);
    setSubmitting(true);
    try {
      await onSubmit();
      onClose();
    } catch {
      setError(
        t('admin.subscriptions.cancelError', {
          defaultValue: 'Could not update the subscription',
        }),
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>
            {t(
              isPeriodEnd
                ? 'admin.subscriptions.cancelAtPeriodEndTitle'
                : 'admin.subscriptions.cancelNowTitle',
              {
                defaultValue: isPeriodEnd
                  ? 'Cancel subscription at period end'
                  : 'Cancel subscription immediately',
              },
            )}
          </DialogTitle>
        </DialogHeader>
        <p className="px-1 text-sm">
          {t(
            isPeriodEnd
              ? 'admin.subscriptions.cancelAtPeriodEndDescription'
              : 'admin.subscriptions.cancelNowDescription',
            {
              defaultValue: isPeriodEnd
                ? 'The subscriber keeps access until the end of the period they have paid for. This does not charge or refund anything.'
                : 'The subscriber loses access to the paid community right away. The current period is not refunded.',
            },
          )}
        </p>
        <p className="mt-2 text-sm font-medium">
          @{subscriber.profile.handle}
          {subscriber.profile.displayName
            ? ` (${subscriber.profile.displayName})`
            : ''}
        </p>
        {error ? (
          <p className="border-error/40 text-error mt-2 rounded-md border p-2 text-sm">
            {error}
          </p>
        ) : null}
        <DialogActions
          cancelLabel={t('common.actions.cancel', { defaultValue: 'Cancel' })}
          onCancel={onClose}
          actionLabel={t(
            isPeriodEnd
              ? 'admin.subscriptions.cancelAtPeriodEnd'
              : 'admin.subscriptions.cancelNow',
            {
              defaultValue: isPeriodEnd
                ? 'Cancel at period end'
                : 'Cancel immediately',
            },
          )}
          onAction={handleSubmit}
          actionVariant="destructive"
          disabled={submitting}
        />
      </DialogContent>
    </Dialog>
  );
}

function RefundSubscriptionModal({
  subscriber,
  onClose,
  onSubmit,
}: {
  subscriber: AdminSubscriber;
  onClose: () => void;
  onSubmit: () => Promise<void>;
}) {
  const t = useT();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async () => {
    setError(null);
    setSubmitting(true);
    try {
      await onSubmit();
      onClose();
    } catch {
      setError(
        t('admin.subscriptions.refundError', {
          defaultValue: 'Could not refund the invoice',
        }),
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>
            {t('admin.subscriptions.refundTitle', {
              defaultValue: 'Refund latest invoice',
            })}
          </DialogTitle>
        </DialogHeader>
        <p className="px-1 text-sm">
          {t('admin.subscriptions.refundDescription', {
            defaultValue:
              'Refund the most recent paid invoice. This action is irreversible and is logged in the audit trail.',
          })}
        </p>
        <p className="mt-2 text-sm font-medium">
          @{subscriber.profile.handle}
          {subscriber.profile.displayName
            ? ` (${subscriber.profile.displayName})`
            : ''}
        </p>
        {error ? (
          <p className="border-error/40 text-error mt-2 rounded-md border p-2 text-sm">
            {error}
          </p>
        ) : null}
        <DialogActions
          cancelLabel={t('common.actions.cancel', { defaultValue: 'Cancel' })}
          onCancel={onClose}
          actionLabel={t('admin.subscriptions.refund', {
            defaultValue: 'Refund latest invoice',
          })}
          onAction={handleSubmit}
          actionVariant="destructive"
          disabled={submitting}
        />
      </DialogContent>
    </Dialog>
  );
}
