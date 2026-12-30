import { describe, expect, it } from 'vitest';
import { MAIN_NAV_PLUGIN_SLOTS } from './mainNavPluginSlots';

describe('MAIN_NAV_PLUGIN_SLOTS', () => {
  const names = Object.values(MAIN_NAV_PLUGIN_SLOTS);

  it('has four unique names', () => {
    expect(new Set(names).size).toBe(4);
  });

  it('keeps every name under plugins.navigation.main', () => {
    expect(
      names.every((name) => name.startsWith('plugins.navigation.main.')),
    ).toBe(true);
  });
});
