import { View } from 'react-native';
import React from 'react';
import { PublicNotification } from '@openpeepshq/common';
import { isReportResolutionNotice } from '@openpeepshq/common/lib';
import { NotificationWrapper } from '../NotificationWrapper';
import { ThemedText } from '../../ui/themed-text';
import { FlagIcon } from '../../icons/index';
import { UpdatingDate } from '../../custom/date/updating-date';
import { useTranslation } from 'react-i18next';

interface NotificationTypeProps {
  notification: PublicNotification;
}

/**
 * Outcome notice for the person who filed a report. There is no sender (a
 * moderator resolved it) and the body must stay neutral: it never names the
 * moderator, the reporter's comment, or the moderation note — only whether
 * action was taken or the report was reviewed with no action (#1763).
 */
export const ReportResolved: React.FC<NotificationTypeProps> = ({
  notification,
}) => {
  const { t } = useTranslation();
  const notice = isReportResolutionNotice(notification.data)
    ? notification.data
    : undefined;
  const actionTaken = notice?.actionTaken ?? false;

  return (
    <NotificationWrapper seen={notification.seen} showProfile={false}>
      <View className="flex-row items-center gap-2">
        <FlagIcon className="h-4 w-4 text-foreground" />
        <ThemedText className="font-semibold">
          {t(
            actionTaken
              ? 'notification.reportResolved.actionTaken'
              : 'notification.reportResolved.reviewed'
          )}
        </ThemedText>
      </View>
      <View className="mt-1 text-sm">
        <UpdatingDate date={notification.createdAt} />
      </View>
    </NotificationWrapper>
  );
};
