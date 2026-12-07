import type { ReportResolution } from '../types';

/**
 * The outcome attached to a `reportResolved` notification's `data` field.
 * It is the *neutral* resolution outcome only — never the reporter's comment,
 * the moderator's note, or the moderator's identity — so a resolved report can
 * notify the reporter without leaking moderation details (#1763).
 */
export type ReportResolutionNotice = {
  actionTaken: boolean;
};

export const isReportResolutionNotice = (
  data: unknown,
): data is ReportResolutionNotice => {
  if (!data || typeof data !== 'object') return false;
  return typeof (data as ReportResolutionNotice).actionTaken === 'boolean';
};

/**
 * Resolutions that signal an action was taken on the reported content versus
 * a reviewed-no-action outcome. Drives the neutral wording shown to the
 * reporter; both branches avoid naming the moderator or the note. Module-
 * private — `isActionTakenReportResolution` is the public surface.
 */
const ACTION_TAKEN_RESOLUTIONS: ReadonlySet<ReportResolution> = new Set([
  'remove',
  'warn',
  'ban',
]);

export const isActionTakenReportResolution = (
  resolution: ReportResolution,
): boolean => ACTION_TAKEN_RESOLUTIONS.has(resolution);
