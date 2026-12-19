import type {
  EmailOptionsWithGlobals,
  ExpandedNotification,
} from '@openpeepshq/common/types';

import type { ReactEmailTemplate } from '../../types';
import { ReportCreatedEmail } from './Email';

const renderSubject = async (
  props: EmailOptionsWithGlobals & { locals: ExpandedNotification },
): Promise<string> => {
  const { t } = props.globals.i18nContext;
  const data = props.locals.data as { reportedHandle?: string };
  return t('emails.reportCreated.subject', {
    reportedHandle: data.reportedHandle ?? '',
  });
};

const template: ReactEmailTemplate<ExpandedNotification> = {
  component: ReportCreatedEmail,
  renderSubject,
};

export default template;
