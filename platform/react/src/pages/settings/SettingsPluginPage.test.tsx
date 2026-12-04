/** @vitest-environment jsdom */
/**
 * Member settings plugin pages against the real registry: a registered
 * `plugins.settings.<slug>` slot gets a row on /settings and renders at
 * /settings/<slug>; a reserved slug does neither.
 */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const translate = vi.hoisted(
  () => (key: string, options?: { defaultValue?: string }) =>
    options?.defaultValue ?? key,
);

vi.mock('../../i18n', () => ({ useT: () => translate }));

vi.mock('../../index', () => ({
  useT: () => translate,
  useSetPageHeader: () => undefined,
}));

vi.mock('../../components', async () => ({
  ...(await vi.importActual<object>(
    '../../components/registry/PluginRegistryProvider',
  )),
  ...(await vi.importActual<object>('../../components/registry/PluginSlot')),
  useCurrentProfile: () => undefined,
  useServerInfo: () => ({}),
  ConfigMenuButton: (props: { action: string; titleFallback?: string }) =>
    createElement('a', { href: props.action }, props.titleFallback),
}));

import { PluginRegistryProvider } from '../../components/registry/PluginRegistryProvider';
import { Settings } from './Index';
import { SettingsPluginPage } from './SettingsPluginPage';

let root: Root;
let container: HTMLDivElement;

const renderAt = (path: string) =>
  act(async () => {
    root.render(
      <PluginRegistryProvider>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/settings" element={<Settings />} />
            <Route
              path="/settings/:pluginPage"
              element={<SettingsPluginPage />}
            />
          </Routes>
        </MemoryRouter>
      </PluginRegistryProvider>,
    );
  });

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  container = document.createElement('div');
  root = createRoot(container);
  const register = window.__OPENPEEPS_PLUGINS__!.registerComponent;
  register('plugins.settings.profile-links', 'links', () => (
    <p>Links editor</p>
  ));
  register('plugins.settings.theme', 'shadow', () => <p>Shadow page</p>);
});

afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
});

describe('member settings plugin pages', () => {
  it('lists a registered page on /settings, but not a reserved slug', async () => {
    await renderAt('/settings');
    expect(
      container.querySelector('a[href="/settings/profile-links"]')?.textContent,
    ).toBe('Profile Links');
    // The host's own theme row is the only one.
    expect(container.querySelectorAll('a[href="/settings/theme"]').length).toBe(
      1,
    );
  });

  it('renders the registered component at its page', async () => {
    await renderAt('/settings/profile-links');
    expect(container.textContent).toBe('Links editor');
  });

  it('redirects a reserved slug to /settings', async () => {
    await renderAt('/settings/theme');
    expect(container.textContent).not.toContain('Shadow page');
    expect(
      container.querySelector('a[href="/settings/profile-links"]'),
    ).not.toBeNull();
  });
});
