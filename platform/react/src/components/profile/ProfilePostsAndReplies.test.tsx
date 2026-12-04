/** @vitest-environment jsdom */
/** Profile plugin tabs against the real registry. */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { PublicProfile } from '@openpeepshq/common/types';

vi.mock('../../i18n', () => ({
  useT: () => (key: string, options?: { defaultValue?: string }) =>
    options?.defaultValue ?? key,
}));
vi.mock('../../contexts/openpeeps', () => ({
  useOpenpeeps: () => ({
    openpeepsApi: new Proxy({}, { get: () => () => ({ data: undefined }) }),
  }),
}));
vi.mock('../../contexts/router', () => ({ useNavigate: () => vi.fn() }));
vi.mock('../../hooks', () => ({ useFeedListParams: () => ({}) }));
vi.mock('../post/Feed', () => ({
  Feed: () => createElement('p', null, 'Core feed'),
}));
vi.mock('../groups/GroupCard', () => ({ GroupCard: () => null }));
vi.mock('./ProfileActivitySummary', () => ({
  ProfileActivitySummary: () => null,
}));

import { PluginRegistryProvider } from '../registry/PluginRegistryProvider';
import { ProfilePostsAndReplies } from './ProfilePostsAndReplies';

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

it('adds a tab for a registered slot and renders it with the profile', async () => {
  const register = window.__OPENPEEPS_PLUGINS__!.registerComponent;
  register('plugins.profile.tabs.link-tree', 'links', (props) => (
    <p>Links of {(props.profile as PublicProfile).handle}</p>
  ));
  register('plugins.profile.tabs.posts', 'shadow', () => <p>Shadow tab</p>);

  await act(async () => {
    root.render(
      <PluginRegistryProvider>
        <ProfilePostsAndReplies
          profile={{ id: 'p1', handle: 'maya' } as PublicProfile}
        />
      </PluginRegistryProvider>,
    );
  });

  const tabs = [...container.querySelectorAll('nav button')];
  expect(tabs.map((tab) => tab.textContent)).toEqual([
    'Posts',
    'Groups',
    'Link Tree',
  ]);
  expect(container.textContent).toContain('Core feed');

  act(() => (tabs[2] as HTMLButtonElement).click());
  expect(container.textContent).toContain('Links of maya');
  expect(container.textContent).not.toContain('Core feed');
});
