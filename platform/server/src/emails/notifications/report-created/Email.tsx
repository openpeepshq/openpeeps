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
    comment?: string;
  };
  const notice = isModeratorReportNotice(locals.data) ? locals.data : undefined;
  const reportUrl = notice
    ? `${globals.serverData.rootUrl}/admin/moderation/reports/@${data.reportedHandle ?? ''}`
    : undefined;

  return (
    <BaseEmailLayout
      globals={globals}
      previewText={t('emails.reportCreated.intro', {
        profileName: profileName(locals.senderProfile as PublicProfile),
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
          })}
        </Text>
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
