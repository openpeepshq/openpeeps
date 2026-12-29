import type { ExpandedNotification } from '@openpeepshq/common/types';
import { isModeratorReportNotice, truncateText } from '@openpeepshq/common/lib';
import { findReport } from '@openpeepshq/core/reports';
import { maybeCreateNotification } from '@openpeepshq/core/notifications';
import { listProfilesWithCapabilities } from '@openpeepshq/core/profiles';
import { moderatorsToNotify } from './reportCreated/recipients';
import { REPORT_RECIPIENT_CAPABILITIES } from './reportCreated';

/**
 * Enriches a moderator report notification's `data` with the report context
 * the push/email/feed renderers interpolate (`reportedHandle`, reporter
 * handle, comment, resolution) so all three share one enrichment point. The
 * report row is re-read lazily at render time; the notification's stored
 * `data` keeps only ids so it never holds a stale copy of mutable report
 * state.
 */
export const withReportContext = async (
  notification: ExpandedNotification,
): Promise<ExpandedNotification> => {
  const notice = isModeratorReportNotice(notification.data)
    ? notification.data
    : undefined;
  // No-op contract is structural: a non-moderator notification is returned
  // untouched, so no enrichment keys (not even undefined ones) can leak into
  // its `data` on the way through the expander (#146 round-7 review).
  if (!notice) return notification;
  const report = await findReport(notice.reportId);
  return {
    ...notification,
    // `notice` is the narrowed `notification.data` itself, so spreading it
    // preserves any extra payload fields while keeping the spread type-safe.
    data: {
      ...notice,
      reportId: notice.reportId,
      reportedHandle: report?.reportedProfile?.handle,
      reporterHandle: report?.reporterProfile?.handle,
      // The report category and type (profile vs post) are read live from the
      // report row so the renderers can show "reason" and the report-type
      // qualifier in the copy, which the spec requires but the stored `data`
      // (ids only) does not carry (#146 round-6 review).
      category: report?.category,
      isProfileReport: report ? report.reportedPosts.length === 0 : undefined,
      // The comment can run to 1000 chars (reportDataSchema); push bodies and
      // email paragraphs render it verbatim, so trim here once and let push
      // and email share the excerpt (#146 review: "comment excerpt").
      comment: truncateText(report?.comment, 160),
      resolution: notice.resolution ?? report?.resolution,
    },
  } as ExpandedNotification;
};

/**
 * What a `reportUpdated` emission means for the moderator-facing notices:
 * `resolved` when the report went open → resolved, `reopened` when it went
 * resolved → open, and `none` for transitions that must not notify (open →
 * open and resolved → resolved rewrites).
 */
export const reportTransition = (
  previousResolution: unknown,
  nextResolution: unknown,
): 'resolved' | 'reopened' | 'none' => {
  if (previousResolution === undefined && nextResolution !== undefined) {
    return 'resolved';
  }
  if (previousResolution !== undefined && nextResolution === undefined) {
    return 'reopened';
  }
  return 'none';
};

/**
 * Build the `reportUpdated` handler for one moderator-facing notice
 * transition. Both handler modules listen on the same event (two notification
 * types so users can toggle them separately), and `registerOnceHandler`
 * appends registrations without deduping (`events/once.ts`), so each module
 * must bind a handler scoped to its own transition — one shared handler on
 * both modules runs twice per emission and notifies every moderator twice
 * (#146 round-3 review).
 */
export const reportUpdatedHandlerFor =
  (transition: 'resolved' | 'reopened') =>
  async (
    reportArg: unknown,
    previousResolutionArg: unknown,
    actorArg: unknown,
  ) => {
    const report = reportArg as { id: string; resolution?: string };
    // The once-queue transport is BullMQ JSON (`hub.emit` → `queue.add` →
    // worker fan-out), which serializes an `undefined` arg slot to `null`
    // (#146 round-4 review); restore the real pre-update state before the
    // transition check, a genuine `null` resolution never occurs in the
    // schema so mapping it to `undefined` is unambiguous.
    const previousResolution =
      previousResolutionArg ?? (undefined as string | undefined);
    const actor = actorArg as { id?: string } | undefined;
    if (
      reportTransition(previousResolution, report.resolution) !== transition
    ) {
      return;
    }

    // The moderator who acted obviously knows; everyone else holding
    // `core-reports-read` through an instance role gets the notice (#146).
    // `skipBlockPairCheck`: a reporter who blocked a moderator must not silence
    // the moderation queue.
    const moderatorProfiles = await listProfilesWithCapabilities([
      ...REPORT_RECIPIENT_CAPABILITIES,
    ]);
    const byId = new Map(moderatorProfiles.map((p) => [p.id, p]));
    for (const profileId of moderatorsToNotify(
      moderatorProfiles.map((p) => p.id),
      actor?.id,
    )) {
      const profile = byId.get(profileId);
      if (!profile) continue;
      await maybeCreateNotification(
        profile,
        {
          type: transition === 'resolved' ? 'reportClosed' : 'reportReopened',
          fromProfileId: actor?.id,
          data: {
            reportId: report.id,
            ...(transition === 'resolved'
              ? { resolution: report.resolution }
              : {}),
          },
        },
        { skipBlockPairCheck: true },
      );
    }
  };
