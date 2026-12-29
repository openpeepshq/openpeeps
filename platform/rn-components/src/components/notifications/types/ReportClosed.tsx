import { View } from 'react-native';
import React from 'react';
import { PublicNotification } from '@openpeepshq/common';
import { NotificationWrapper } from '../NotificationWrapper';
import { ThemedText } from '../../ui/themed-text';
import { FlagIcon } from '../../icons/index';
import { UpdatingDate } from '../../custom/date/updating-date';
import { useTranslation } from 'react-i18next';
import { profileName } from '@openpeepshq/common/lib';

interface NotificationTypeProps {
  notification: PublicNotification;
}

/**
 * Moderator-facing notice that a report was closed (resolved). The sender is
 * the moderator who acted; the row stays neutral and never surfaces the
 * reporter's comment or moderation notes (#146).
 */
export const ReportClosed: React.FC<NotificationTypeProps> = ({
  notification,
}) => {
  const { t } = useTranslation();
  const profile = notification.senderProfile!;

  return (
    <NotificationWrapper profile={profile} seen={notification.seen} showProfile>
      <View className="flex-row items-center gap-2">
        <FlagIcon className="h-4 w-4 text-foreground" />
        <ThemedText className="font-semibold">
          {t('notification.reportClosed.text', {
            profileName: profileName(profile),
          })}
        </ThemedText>
      </View>
      <View className="mt-1 text-sm">
        <UpdatingDate date={notification.createdAt} />
      </View>
    </NotificationWrapper>
  );
};
