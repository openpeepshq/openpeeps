import type {
  ExpandedNotification,
  NotificationHandler,
} from '@openpeepshq/common/types';
import { notificationAll } from '@openpeepshq/common/types';

import { initI18nEmailContext } from '../../../i18n';
import { PUSH_INVALIDATE } from '../../pushInvalidation';
import { withReportContext, reportUpdatedHandlerFor } from '../reportContext';

const pushRenderer = async (notification: ExpandedNotification) => {
  const { t } = await initI18nEmailContext();
  const data = notification.data as {
    reportedHandle?: string;
    comment?: string;
  };
  return {
    title: t('emails.reportReopened.subject', {
      reportedHandle: data.reportedHandle ?? '',
    }),
    options: {
      body: data.comment,
      actions: [
        {
          action: `goto:/admin/moderation/reports/@${data.reportedHandle ?? ''}`,
          title: t('emails.reportReopened.cta'),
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
  type: 'reportReopened',
  event: 'reportUpdated',
  requiredCapabilities: ['core-reports-read'],
  defaultSettings: notificationAll,
  eventHandler: reportUpdatedHandlerFor('reopened'),
  expander: withReportContext,
  pushRenderer,
} satisfies NotificationHandler;
