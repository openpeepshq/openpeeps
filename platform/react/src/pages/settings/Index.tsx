import { useMemo } from 'react';
import { isOwnerProfile } from '@openpeepshq/common';
import { useT, useSetPageHeader } from '../../index';
import {
  ConfigMenuButton,
  useCurrentProfile,
  usePluginRegistry,
  useServerInfo,
} from '../../components';
import {
  humanizeSettingsPluginSlug,
  SETTINGS_PLUGIN_SLOT_PREFIX,
  settingsPluginPageSlug,
} from './settingsPluginPages';

export function Settings() {
  const t = useT();
  const profile = useCurrentProfile();
  const serverInfo = useServerInfo();
  const { listSlots } = usePluginRegistry();
  const pluginPages = useMemo(
    () =>
      listSlots(SETTINGS_PLUGIN_SLOT_PREFIX).flatMap((slot) => {
        const slug = settingsPluginPageSlug(slot);
        if (!slug) return [];
        return [{ slug, label: humanizeSettingsPluginSlug(slug) }];
      }),
    [listSlots],
  );

  useSetPageHeader('Settings', undefined, 'settings-page-heading');

  const stripeMembershipEnabled =
    !!serverInfo.payments?.stripe?.paidMembership?.enabled &&
    !(profile && isOwnerProfile(profile));

  return (
    <nav
      aria-label={t('settings.menu', { defaultValue: 'Settings' })}
      className="p-4"
    >
      <ConfigMenuButton
        translationPrefix="settings.publicProfile"
        action="/settings/public-profile"
        testId="settings-link-public-profile"
      />
      <ConfigMenuButton
        translationPrefix="settings.account"
        action="/settings/account"
        testId="settings-link-account"
      />
      <ConfigMenuButton
        translationPrefix="settings.blocked"
        action="/settings/blocked"
        testId="settings-link-blocked"
      />
      <ConfigMenuButton
        translationPrefix="settings.notifications"
        action="/settings/notifications"
        testId="settings-link-notifications"
      />
      <ConfigMenuButton
        translationPrefix="settings.accessTokens"
        action="/settings/access-tokens"
      />
      <ConfigMenuButton
        translationPrefix="settings.connectedApps"
        action="/settings/connected-apps"
        testId="settings-link-connected-apps"
      />
      <ConfigMenuButton
        translationPrefix="settings.theme"
        action="/settings/theme"
        testId="settings-link-theme"
      />
      <ConfigMenuButton
        translationPrefix="settings.language"
        action="/settings/language"
      />
      <ConfigMenuButton
        translationPrefix="settings.timezone"
        action="/settings/timezone"
        testId="settings-link-timezone"
      />
      <ConfigMenuButton
        translationPrefix="settings.feed"
        action="/settings/feed"
        testId="settings-link-feed"
      />
      <ConfigMenuButton
        translationPrefix="settings.calendarFeed"
        action="/settings/calendar-feed"
        testId="settings-link-calendar-feed"
      />
      {stripeMembershipEnabled && (
        <ConfigMenuButton
          translationPrefix="settings.billing"
          action="/settings/billing"
          testId="settings-link-billing"
        />
      )}
      {pluginPages.map(({ slug, label }) => (
        <ConfigMenuButton
          key={slug}
          translationPrefix={`settings.plugins.${slug}`}
          action={`/settings/${slug}`}
          titleFallback={label}
          descriptionFallback={t('settings.pluginPage.description', {
            defaultValue: 'Manage this plugin.',
          })}
        />
      ))}
    </nav>
  );
}
