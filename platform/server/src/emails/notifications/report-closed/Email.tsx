import { Button, Container, Section, Text } from 'react-email';
import type {
  EmailGlobals,
  ExpandedNotification,
  PublicProfile,
  ReportResolution,
} from '@openpeepshq/common/types';
import {
  isActionTakenReportResolution,
  isModeratorReportNotice,
  profileName,
} from '@openpeepshq/common/lib';

import { BaseEmailLayout } from '../../BaseEmailLayout';
import { emailStyles } from '../../styles';

const REPORT_RESOLUTIONS: ReadonlySet<string> = new Set([
  'remove',
  'warn',
  'ban',
  'ignore',
]);
const asReportResolution = (value: unknown): ReportResolution | undefined =>
  typeof value === 'string' && REPORT_RESOLUTIONS.has(value)
    ? (value as ReportResolution)
    : undefined;

export const ReportClosedEmail = ({
  globals,
  locals,
}: {
  globals: EmailGlobals;
  locals: ExpandedNotification;
}) => {
  const { t } = globals.i18nContext;
  const data = (locals.data ?? {}) as {
    reportedHandle?: string;
    reporterHandle?: string;
    comment?: string;
    resolution?: string;
  };
  const notice = isModeratorReportNotice(locals.data) ? locals.data : undefined;
  const reportUrl = notice
    ? `${globals.serverData.rootUrl}/admin/moderation/reports/@${data.reportedHandle ?? ''}`
    : undefined;
  const resolution = asReportResolution(data.resolution);

  return (
    <BaseEmailLayout
      globals={globals}
      previewText={t('emails.reportClosed.intro', {
        reportedHandle: data.reportedHandle ?? '',
        reporterHandle: data.reporterHandle ?? '',
        moderatorName: profileName(locals.senderProfile as PublicProfile),
      })}
      showGreeting
      recipientProfile={locals.recipientProfile}
    >
      <Text style={emailStyles.heading}>
        {t('emails.reportClosed.subject', {
          moderatorName: profileName(locals.senderProfile as PublicProfile),
          reportedHandle: data.reportedHandle ?? '',
        })}
      </Text>
      <Container style={emailStyles.contentContainer}>
        <Text style={emailStyles.paragraph}>
          {t('emails.reportClosed.intro', {
            reportedHandle: data.reportedHandle ?? '',
            reporterHandle: data.reporterHandle ?? '',
            moderatorName: profileName(locals.senderProfile as PublicProfile),
          })}
        </Text>
        {resolution ? (
          <Text style={emailStyles.paragraph}>
            {t('emails.reportClosed.resolutionHeading')}:{' '}
            {isActionTakenReportResolution(resolution)
              ? t('emails.reportResolved.actionTakenTitle')
              : t('emails.reportResolved.reviewedTitle')}
          </Text>
        ) : null}
        {typeof data.comment === 'string' && data.comment ? (
          <>
            <Text style={emailStyles.paragraph}>
              {t('emails.reportClosed.commentsHeading')}
            </Text>
            <Text style={emailStyles.paragraph}>{data.comment}</Text>
          </>
        ) : null}
      </Container>
      {reportUrl ? (
        <Section style={emailStyles.ctaContainer}>
          <Button href={reportUrl} style={emailStyles.button}>
            {t('emails.reportClosed.cta')}
          </Button>
        </Section>
      ) : null}
    </BaseEmailLayout>
  );
};
