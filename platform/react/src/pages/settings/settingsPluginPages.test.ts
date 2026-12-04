import { describe, expect, it } from 'vitest';
import {
  humanizeSettingsPluginSlug,
  RESERVED_SETTINGS_SLUGS,
  settingsPluginPageSlug,
  settingsPluginSlotName,
} from './settingsPluginPages';

describe('settingsPluginPageSlug', () => {
  it('accepts a one-segment plugin slot', () => {
    expect(settingsPluginPageSlug('plugins.settings.profile-links')).toBe(
      'profile-links',
    );
  });

  it.each([...RESERVED_SETTINGS_SLUGS])('rejects host route %s', (slug) => {
    expect(settingsPluginPageSlug(settingsPluginSlotName(slug))).toBe(null);
  });

  it('rejects nested or unknown prefixes', () => {
    expect(settingsPluginPageSlug('plugins.settings.profile-links.extra')).toBe(
      null,
    );
    expect(settingsPluginPageSlug('plugins.header')).toBe(null);
  });
});

describe('settingsPluginSlotName', () => {
  it('builds the approved settings slot', () => {
    expect(settingsPluginSlotName('profile-links')).toBe(
      'plugins.settings.profile-links',
    );
  });
});

describe('humanizeSettingsPluginSlug', () => {
  it('title-cases kebab slugs and uppercases short tokens', () => {
    expect(humanizeSettingsPluginSlug('profile-links')).toBe('Profile Links');
    expect(humanizeSettingsPluginSlug('peeps-ai')).toBe('Peeps AI');
  });
});
