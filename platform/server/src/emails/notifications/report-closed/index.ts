import type {
  EmailOptionsWithGlobals,
  ExpandedNotification,
  PublicProfile,
} from '@openpeepshq/common/types';
import { profileName } from '@openpeepshq/common/lib';

import type { ReactEmailTemplate } from '../../types';
import { ReportClosedEmail } from './Email';

const renderSubject = async (
  props: EmailOptionsWithGlobals & { locals: ExpandedNotification },
): Promise<string> => {
  const { t } = props.globals.i18nContext;
  const data = props.locals.data as { reportedHandle?: string };
  return t('emails.reportClosed.subject', {
    moderatorName: profileName(
      props.locals.senderProfile as PublicProfile | undefined,
    ),
    reportedHandle: data.reportedHandle ?? '',
  });
};

const template: ReactEmailTemplate<ExpandedNotification> = {
  component: ReportClosedEmail,
  renderSubject,
};

export default template;
