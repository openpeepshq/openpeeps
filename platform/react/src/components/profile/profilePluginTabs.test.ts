import { describe, expect, it } from 'vitest';
import {
  humanizeProfilePluginTabSlug,
  profilePluginTabSlotName,
  profilePluginTabSlug,
} from './profilePluginTabs';

describe('profilePluginTabSlug', () => {
  it('accepts a one-segment plugin slot', () => {
    expect(profilePluginTabSlug('plugins.profile.tabs.whiteboard')).toBe(
      'whiteboard',
    );
  });

  it('rejects the host profile tabs', () => {
    expect(profilePluginTabSlug('plugins.profile.tabs.posts')).toBe(null);
    expect(profilePluginTabSlug('plugins.profile.tabs.activity')).toBe(null);
    expect(profilePluginTabSlug('plugins.profile.tabs.groups')).toBe(null);
  });

  it('rejects nested or unknown prefixes', () => {
    expect(profilePluginTabSlug('plugins.profile.tabs.whiteboard.extra')).toBe(
      null,
    );
    expect(profilePluginTabSlug('plugins.profile.fields')).toBe(null);
  });
});

describe('profilePluginTabSlotName', () => {
  it('builds the approved profile tab slot', () => {
    expect(profilePluginTabSlotName('whiteboard')).toBe(
      'plugins.profile.tabs.whiteboard',
    );
  });
});

describe('humanizeProfilePluginTabSlug', () => {
  it('title-cases kebab slugs', () => {
    expect(humanizeProfilePluginTabSlug('whiteboard')).toBe('Whiteboard');
    expect(humanizeProfilePluginTabSlug('link-tree')).toBe('Link Tree');
  });
});
