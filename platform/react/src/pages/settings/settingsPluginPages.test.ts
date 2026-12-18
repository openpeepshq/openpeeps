import { describe, expect, it } from 'vitest';
import {
  humanizeSettingsPluginSlug,
  settingsPluginPageSlug,
  settingsPluginSlotName,
} from './settingsPluginPages';

describe('settingsPluginPageSlug', () => {
  it('accepts a one-segment plugin slot', () => {
    expect(settingsPluginPageSlug('plugins.settings.profile-links')).toBe(
      'profile-links',
    );
  });

  it('rejects host settings routes', () => {
    expect(settingsPluginPageSlug('plugins.settings.public-profile')).toBe(
      null,
    );
    expect(settingsPluginPageSlug('plugins.settings.access-tokens')).toBe(null);
    expect(settingsPluginPageSlug('plugins.settings.theme')).toBe(null);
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
