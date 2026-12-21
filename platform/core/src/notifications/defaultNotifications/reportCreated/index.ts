import type {
  ExpandedNotification,
  NotificationHandler,
} from '@openpeepshq/common/types';
import { notificationAll } from '@openpeepshq/common/types';

import { listProfilesWithCapabilities } from '@openpeepshq/core/profiles';
import { maybeCreateNotification } from '@openpeepshq/core/notifications';
import { initI18nEmailContext } from '../../../i18n';
import { PUSH_INVALIDATE } from '../../pushInvalidation';
import { withReportContext } from '../reportContext';
import { moderatorsToNotify } from './recipients';

export const REPORT_RECIPIENT_CAPABILITIES = ['core-reports-read'] as const;

export const reportCreatedHandler = async (reportArg: unknown) => {
  const report = reportArg as {
    id: string;
    reporterProfile?: { id: string };
  };
  const moderatorProfiles = await listProfilesWithCapabilities([
    ...REPORT_RECIPIENT_CAPABILITIES,
  ]);
  // `skipBlockPairCheck`: a reporter who blocked a moderator must not silence
  // the moderation queue (#146). A deleted reporter's report (`reporterProfile`
  // unset) still reaches every capability holder: `moderatorsToNotify` only
  // excludes a profile when one is actually passed.
  const byId = new Map(moderatorProfiles.map((p) => [p.id, p]));
  for (const profileId of moderatorsToNotify(
    moderatorProfiles.map((p) => p.id),
    report.reporterProfile?.id,
  )) {
    const profile = byId.get(profileId);
    if (!profile) continue;
    await maybeCreateNotification(
      profile,
      {
        type: 'reportCreated',
        fromProfileId: report.reporterProfile?.id,
        data: { reportId: report.id },
      },
      { skipBlockPairCheck: true },
    );
  }
};

const pushRenderer = async (notification: ExpandedNotification) => {
  const { t } = await initI18nEmailContext();
  const data = notification.data as {
    reportedHandle?: string;
    comment?: string;
  };
  return {
    title: t('emails.reportCreated.subject', {
      reportedHandle: data.reportedHandle ?? '',
    }),
    options: {
      body: data.comment,
      actions: [
        {
          action: `goto:/admin/moderation/reports/@${data.reportedHandle ?? ''}`,
          title: t('emails.reportCreated.cta'),
        },
      ],
    },
    invalidateQueries: [PUSH_INVALIDATE.notifications],
  };
};

export default {
  type: 'reportCreated',
  event: 'reportCreated',
  requiredCapabilities: [...REPORT_RECIPIENT_CAPABILITIES],
  defaultSettings: notificationAll,
  eventHandler: reportCreatedHandler,
  expander: withReportContext,
  pushRenderer,
} satisfies NotificationHandler;
