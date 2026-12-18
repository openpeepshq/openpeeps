import { Navigate, useParams } from 'react-router-dom';
import { PluginSlot } from '../../components';
import { useSetPageHeader, useT } from '../../index';
import {
  humanizeSettingsPluginSlug,
  settingsPluginPageSlug,
  settingsPluginSlotName,
} from './settingsPluginPages';

export const SettingsPluginPage = () => {
  const t = useT();
  const { pluginPage } = useParams();
  const slug = typeof pluginPage === 'string' ? pluginPage : '';
  const slot = slug ? settingsPluginSlotName(slug) : null;
  const valid = Boolean(slot && settingsPluginPageSlug(slot) === slug);

  useSetPageHeader(
    valid
      ? t(`settings.plugins.${slug}.title`, {
          defaultValue: humanizeSettingsPluginSlug(slug),
        })
      : t('settings.menu', { defaultValue: 'Settings' }),
  );

  if (!valid || !slot) {
    return <Navigate to="/settings" replace />;
  }

  return (
    <div className="p-4">
      <PluginSlot name={slot} />
    </div>
  );
};
