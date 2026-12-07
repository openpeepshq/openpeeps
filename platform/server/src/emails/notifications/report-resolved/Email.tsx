import { Text } from 'react-email';
import type {
  EmailGlobals,
  ExpandedNotification,
} from '@openpeepshq/common/types';
import { isReportResolutionNotice } from '@openpeepshq/common/lib';

import { BaseEmailLayout } from '../../BaseEmailLayout';
import { emailStyles } from '../../styles';

export const ReportResolvedEmail = ({
  globals,
  locals,
}: {
  globals: EmailGlobals;
  locals: ExpandedNotification;
}) => {
  const { t } = globals.i18nContext;
  // Neutral outcome wording only: the notice carries a boolean `actionTaken`
  // flag and never the reporter's comment, the moderator's note, or who acted.
  const notice = isReportResolutionNotice(locals.data)
    ? locals.data
    : undefined;
  const actionTaken = notice?.actionTaken ?? false;

  return (
    <BaseEmailLayout
      globals={globals}
      previewText={t('emails.reportResolved.body')}
      showGreeting
      recipientProfile={locals.recipientProfile}
    >
      <Text style={emailStyles.heading}>
        {t(
          actionTaken
            ? 'emails.reportResolved.actionTakenTitle'
            : 'emails.reportResolved.reviewedTitle',
        )}
      </Text>
      <Text style={emailStyles.paragraph}>
        {t('emails.reportResolved.body')}
      </Text>
    </BaseEmailLayout>
  );
};
