import { Button, Container, Section, Text } from 'react-email';
import type {
  EmailGlobals,
  ExpandedNotification,
  PublicProfile,
} from '@openpeepshq/common/types';
import { reportResolutionSchema } from '@openpeepshq/common/types';
import { isModeratorReportNotice, profileName } from '@openpeepshq/common/lib';

import { BaseEmailLayout } from '../../BaseEmailLayout';
import { emailStyles } from '../../styles';

const asReportResolution = (value: unknown) => {
  // Derive the accepted set from the Zod schema rather than a hand-written
  // duplicate — the hand-rolled list also missed the valid `other`
  // resolution (#146 round-3 review).
  const parsed = reportResolutionSchema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
};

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
    isProfileReport?: boolean;
    comment?: string;
    resolution?: string;
  };
  const notice = isModeratorReportNotice(locals.data) ? locals.data : undefined;
  const reportUrl = notice
    ? `${globals.serverData.rootUrl}/admin/moderation/reports/@${data.reportedHandle ?? ''}`
    : undefined;
  const resolution = asReportResolution(data.resolution);
  // Spec copy: "The [post|profile] report for …" — the type is read live from
  // the report row via the expander (`isProfileReport`) and translated per
  // locale; fall back to the common shape so the copy stays grammatical when
  // the row is unavailable (#146 round-6 review).
  const reportType = t(
    data.isProfileReport ? 'reports.types.profile' : 'reports.types.post',
  );

  return (
    <BaseEmailLayout
      globals={globals}
      previewText={t('emails.reportClosed.intro', {
        reportedHandle: data.reportedHandle ?? '',
        reporterHandle: data.reporterHandle ?? '',
        moderatorName: profileName(locals.senderProfile as PublicProfile),
        reportType,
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
            reportType,
          })}
        </Text>
        {resolution ? (
          <Text style={emailStyles.paragraph}>
            {t('emails.reportClosed.resolutionHeading')}:{' '}
            {t(`reports.resolutions.${resolution}Description`)}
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
