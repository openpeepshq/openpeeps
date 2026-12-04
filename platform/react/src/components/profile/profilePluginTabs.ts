export const PROFILE_PLUGIN_TAB_SLOT_PREFIX = 'plugins.profile.tabs.';

// The profile page's own tabs, which a plugin tab must not shadow.
export const RESERVED_PROFILE_TAB_SLUGS = new Set([
  'posts',
  'activity',
  'groups',
]);

const PLUGIN_TAB_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const profilePluginTabSlotName = (slug: string) =>
  `${PROFILE_PLUGIN_TAB_SLOT_PREFIX}${slug}`;

export const profilePluginTabSlug = (slot: string) => {
  if (!slot.startsWith(PROFILE_PLUGIN_TAB_SLOT_PREFIX)) return null;
  const slug = slot.slice(PROFILE_PLUGIN_TAB_SLOT_PREFIX.length);
  if (!PLUGIN_TAB_SLUG.test(slug) || RESERVED_PROFILE_TAB_SLUGS.has(slug)) {
    return null;
  }
  return slug;
};

export const humanizeProfilePluginTabSlug = (slug: string) =>
  slug
    .split('-')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
