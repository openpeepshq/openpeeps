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
 * Moderator-facing notice for a newly filed report. The sender is the
 * reporter (via `fromProfileId`), so the row renders with their avatar and
 * name; the copy intentionally does not disclose the reported profile.
 */
export const ReportCreated: React.FC<NotificationTypeProps> = ({
  notification,
}) => {
  const { t } = useTranslation();
  const profile = notification.senderProfile!;

  return (
    <NotificationWrapper profile={profile} seen={notification.seen} showProfile>
      <View className="flex-row items-center gap-2">
        <FlagIcon className="h-4 w-4 text-foreground" />
        <ThemedText className="font-semibold">
          {t('notification.reportCreated.text', {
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
