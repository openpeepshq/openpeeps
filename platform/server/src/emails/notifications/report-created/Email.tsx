import { Button, Container, Section, Text } from 'react-email';
import type {
  EmailGlobals,
  ExpandedNotification,
  PublicProfile,
} from '@openpeepshq/common/types';
import { isModeratorReportNotice, profileName } from '@openpeepshq/common/lib';

import { BaseEmailLayout } from '../../BaseEmailLayout';
import { emailStyles } from '../../styles';

export const ReportCreatedEmail = ({
  globals,
  locals,
}: {
  globals: EmailGlobals;
  locals: ExpandedNotification;
}) => {
  const { t } = globals.i18nContext;
  const data = (locals.data ?? {}) as {
    reportedHandle?: string;
    category?: string;
    isProfileReport?: boolean;
    comment?: string;
  };
  const notice = isModeratorReportNotice(locals.data) ? locals.data : undefined;
  const reportUrl = notice
    ? `${globals.serverData.rootUrl}/admin/moderation/reports/@${data.reportedHandle ?? ''}`
    : undefined;
  // Spec copy: "made a [post|profile] report" — the type is read live from the
  // report row via the expander (`isProfileReport`) and translated per locale
  // (the qualifier is real copy, not a data word); fall back to the most
  // common shape when the row is unavailable so the copy stays grammatical
  // (#146 round-6 review).
  const reportType = t(
    data.isProfileReport ? 'reports.types.profile' : 'reports.types.post',
  );

  return (
    <BaseEmailLayout
      globals={globals}
      previewText={t('emails.reportCreated.intro', {
        profileName: profileName(locals.senderProfile as PublicProfile),
        reportType,
      })}
      showGreeting
      recipientProfile={locals.recipientProfile}
    >
      <Text style={emailStyles.heading}>
        {t('emails.reportCreated.subject', {
          reportedHandle: data.reportedHandle ?? '',
        })}
      </Text>
      <Container style={emailStyles.contentContainer}>
        <Text style={emailStyles.paragraph}>
          {t('emails.reportCreated.intro', {
            profileName: profileName(locals.senderProfile as PublicProfile),
            reportType,
          })}
        </Text>
        {data.category ? (
          <Text style={emailStyles.paragraph}>
            {t('emails.reportCreated.reasonHeading')}:{' '}
            {t(`reports.categories.${data.category}Description`)}
          </Text>
        ) : null}
        {typeof data.comment === 'string' && data.comment ? (
          <>
            <Text style={emailStyles.paragraph}>
              {t('emails.reportCreated.commentHeading')}
            </Text>
            <Text style={emailStyles.paragraph}>{data.comment}</Text>
          </>
        ) : null}
      </Container>
      {reportUrl ? (
        <Section style={emailStyles.ctaContainer}>
          <Button href={reportUrl} style={emailStyles.button}>
            {t('emails.reportCreated.cta')}
          </Button>
        </Section>
      ) : null}
    </BaseEmailLayout>
  );
};
