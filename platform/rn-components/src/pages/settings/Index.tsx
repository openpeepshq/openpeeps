import React from 'react';
import { ScrollView } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import {
  NativeStackNavigationProp,
  NativeStackScreenProps,
} from '@react-navigation/native-stack';
import { useTranslation } from 'react-i18next';
import { useCurrentProfile } from '@openpeepshq/react';
import {
  MainStackParamList,
  TabStackParamList,
} from '../../components/navigation/types/index';
import { ConfigMenuButton } from '../../components/configuration/index';
import { useSetPageHeader } from '../../components/layout';
import { ThemedView } from '../../components/ui/themed-view';

export const Settings = (
  _: NativeStackScreenProps<TabStackParamList, 'Settings'>
) => {
  const profile = useCurrentProfile();
  const { t } = useTranslation();
  const navigation =
    useNavigation<NativeStackNavigationProp<MainStackParamList>>();

  useSetPageHeader(t('settings.menu'));

  return (
    <ThemedView className="flex-1">
      <ScrollView contentContainerClassName="p-4 pb-12">
        {profile ? (
          <ConfigMenuButton
            translationPrefix="settings.publicProfile"
            onPress={() =>
              navigation.navigate('EditProfile', { handle: profile.handle })
            }
          />
        ) : null}
        <ConfigMenuButton
          translationPrefix="settings.account"
          onPress={() => navigation.navigate('AccountSettings')}
        />
        <ConfigMenuButton
          translationPrefix="settings.blocked"
          onPress={() => navigation.navigate('BlockedSettings')}
        />
        <ConfigMenuButton
          translationPrefix="settings.notifications"
          onPress={() => navigation.navigate('NotificationSettings')}
        />
        <ConfigMenuButton
          translationPrefix="settings.accessTokens"
          onPress={() => navigation.navigate('AccessTokensSettings')}
        />
        <ConfigMenuButton
          translationPrefix="settings.connectedApps"
          onPress={() => navigation.navigate('ConnectedAppsSettings')}
        />
        <ConfigMenuButton
          translationPrefix="settings.theme"
          onPress={() => navigation.navigate('ThemeSettings')}
        />
        <ConfigMenuButton
          translationPrefix="settings.language"
          onPress={() => navigation.navigate('LanguageSettings')}
        />
        <ConfigMenuButton
          translationPrefix="settings.timezone"
          onPress={() => navigation.navigate('TimezoneSettings')}
        />
        <ConfigMenuButton
          translationPrefix="settings.feed"
          onPress={() => navigation.navigate('FeedSettings')}
        />
        <ConfigMenuButton
          translationPrefix="settings.calendarFeed"
          onPress={() => navigation.navigate('CalendarFeedSettings')}
        />
      </ScrollView>
    </ThemedView>
  );
};
