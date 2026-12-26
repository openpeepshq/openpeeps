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

/**
 * Structural guard for the typed view used when enriching stored notice rows:
 * a legacy/plain `{}` data row fails it, so `withReportContext` narrows
 * `notification.data` to `ModeratorReportNotice` instead of touching optional
 * payload fields on `{}` (#146 round-5 build: the bare runtime guard cannot
 * drive that inference by itself).
 */
export const isModeratorReportNoticeType = (
  data: unknown,
): data is ModeratorReportNotice =>
  !!data &&
  typeof data === 'object' &&
  typeof (data as ModeratorReportNotice).reportId === 'string' &&
  ((data as ModeratorReportNotice).resolution === undefined ||
    typeof (data as ModeratorReportNotice).resolution === 'string');
