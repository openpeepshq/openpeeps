import { View } from 'react-native';
import React from 'react';
import { PublicNotification } from '@openpeepshq/common';
import { NotificationWrapper } from '../NotificationWrapper';
import { ThemedText } from '../../ui/themed-text';
import { FlagIcon } from '../../icons/index';
import { UpdatingDate } from '../../custom/date/updating-date';
import { useTranslation } from 'react-i18next';

interface NotificationTypeProps {
  notification: PublicNotification;
}

/**
 * Moderator-facing notice that a report went back to open for review. The
 * sender is the moderator who reopened it; never surfaces any reporter
 * content or moderation context (#146).
 */
export const ReportReopened: React.FC<NotificationTypeProps> = ({
  notification,
}) => {
  const { t } = useTranslation();

  return (
    <NotificationWrapper seen={notification.seen} showProfile>
      <View className="flex-row items-center gap-2">
        <FlagIcon className="h-4 w-4 text-foreground" />
        <ThemedText className="font-semibold">
          {t('notification.reportReopened.text')}
        </ThemedText>
      </View>
      <View className="mt-1 text-sm">
        <UpdatingDate date={notification.createdAt} />
      </View>
    </NotificationWrapper>
  );
};
