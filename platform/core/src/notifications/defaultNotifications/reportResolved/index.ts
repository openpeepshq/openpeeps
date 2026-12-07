import {
  type ExpandedNotification,
  type NotificationHandler,
  type PublicProfile,
  notificationDefaults,
} from '@openpeepshq/common/types';
import { isReportResolutionNotice } from '@openpeepshq/common/lib';
import { maybeCreateNotification } from '@openpeepshq/core/notifications';
import { PUSH_INVALIDATE } from '../../pushInvalidation';

const pushRenderer = async (notification: ExpandedNotification) => {
  // Outcome-only wording: the notice carries a neutral `actionTaken` flag and
  // nothing about the reporter's comment, the moderator's note, or who acted.
  const notice = isReportResolutionNotice(notification.data)
    ? notification.data
    : undefined;
  const title = notice?.actionTaken
    ? 'Action was taken on your report'
    : 'Your report was reviewed';
  return {
    title,
    options: {
      body: notice?.actionTaken
        ? 'A moderator reviewed it and took action.'
        : 'A moderator reviewed it; no further action was needed.',
    },
    invalidateQueries: [PUSH_INVALIDATE.notifications],
  };
};

export default {
  type: 'reportResolved',
  event: 'reportResolved',
  // Reporter-facing default (no moderator identity, no moderation notes):
  // in-app on, push on, email off.
  defaultSettings: notificationDefaults,
  eventHandler: (reporter: unknown, data: unknown) =>
    maybeCreateNotification(reporter as PublicProfile, {
      type: 'reportResolved',
      data,
    }),
  pushRenderer,
} satisfies NotificationHandler;
