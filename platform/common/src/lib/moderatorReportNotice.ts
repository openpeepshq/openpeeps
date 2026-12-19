import type { ReportResolution } from '../types';

/**
 * The moderator-notice payload attached to the `data` field of a
 * `reportCreated` / `reportReopened` / `reportClosed` notification (#146).
 * `resolution` is present only on `reportClosed`.
 */
export type ModeratorReportNotice = {
  reportId: string;
  resolution?: ReportResolution;
};

export const isModeratorReportNotice = (
  data: unknown,
): data is ModeratorReportNotice =>
  !!data &&
  typeof data === 'object' &&
  typeof (data as ModeratorReportNotice).reportId === 'string';
