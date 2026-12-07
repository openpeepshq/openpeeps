import type {
  EmailOptionsWithGlobals,
  ExpandedNotification,
} from '@openpeepshq/common/types';
import { isReportResolutionNotice } from '@openpeepshq/common/lib';

import type { ReactEmailTemplate } from '../../types';
import { ReportResolvedEmail } from './Email';

const renderSubject = async (
  props: EmailOptionsWithGlobals & { locals: ExpandedNotification },
): Promise<string> => {
  const { t } = props.globals.i18nContext;
  const notice = isReportResolutionNotice(props.locals.data)
    ? props.locals.data
    : undefined;
  const actionTaken = notice?.actionTaken ?? false;
  return t(
    actionTaken
      ? 'emails.reportResolved.actionTakenTitle'
      : 'emails.reportResolved.reviewedTitle',
  );
};

const template: ReactEmailTemplate<ExpandedNotification> = {
  component: ReportResolvedEmail,
  renderSubject,
};

export default template;
