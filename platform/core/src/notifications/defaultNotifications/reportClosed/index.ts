import type {
  ExpandedNotification,
  NotificationHandler,
} from '@openpeepshq/common/types';
import { profileName } from '@openpeepshq/common/lib';
import { notificationAll } from '@openpeepshq/common/types';

import { initI18nEmailContext } from '../../../i18n';
import { PUSH_INVALIDATE } from '../../pushInvalidation';
import { withReportContext, reportUpdatedHandlerFor } from '../reportContext';

const pushRenderer = async (notification: ExpandedNotification) => {
  const { t } = await initI18nEmailContext();
  const data = notification.data as {
    reportedHandle?: string;
    reporterHandle?: string;
    comment?: string;
    resolution?: string;
  };
  return {
    title: t('emails.reportClosed.subject', {
      moderatorName: profileName(notification.senderProfile ?? undefined),
      reportedHandle: data.reportedHandle ?? '',
    }),
    options: {
      body: data.comment,
      actions: [
        {
          action: `goto:/admin/moderation/reports/@${data.reportedHandle ?? ''}`,
          title: t('emails.reportClosed.cta'),
        },
      ],
    },
    invalidateQueries: [
      PUSH_INVALIDATE.notifications,
      PUSH_INVALIDATE.unseenCounts,
    ],
  };
};

export default {
  type: 'reportClosed',
  event: 'reportUpdated',
  requiredCapabilities: ['core-reports-read'],
  defaultSettings: notificationAll,
  eventHandler: reportUpdatedHandlerFor('resolved'),
  expander: withReportContext,
  pushRenderer,
} satisfies NotificationHandler;
