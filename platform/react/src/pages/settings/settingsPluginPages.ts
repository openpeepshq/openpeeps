export const SETTINGS_PLUGIN_SLOT_PREFIX = 'plugins.settings.';

// The host's own /settings routes, which a plugin page must not shadow.
export const RESERVED_SETTINGS_SLUGS = new Set([
  'access-tokens',
  'account',
  'billing',
  'blocked',
  'calendar-feed',
  'connected-apps',
  'feed',
  'language',
  'notifications',
  'public-profile',
  'theme',
  'timezone',
]);

const PLUGIN_PAGE_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const settingsPluginSlotName = (slug: string) =>
  `${SETTINGS_PLUGIN_SLOT_PREFIX}${slug}`;

export const settingsPluginPageSlug = (slot: string) => {
  if (!slot.startsWith(SETTINGS_PLUGIN_SLOT_PREFIX)) return null;
  const slug = slot.slice(SETTINGS_PLUGIN_SLOT_PREFIX.length);
  if (!PLUGIN_PAGE_SLUG.test(slug) || RESERVED_SETTINGS_SLUGS.has(slug)) {
    return null;
  }
  return slug;
};

export const humanizeSettingsPluginSlug = (slug: string) =>
  slug
    .split('-')
    .map((part) =>
      part.length <= 2
        ? part.toUpperCase()
        : part.charAt(0).toUpperCase() + part.slice(1),
    )
    .join(' ');
